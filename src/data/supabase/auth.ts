/**
 * Accounts and sessions (supabase-js GoTrue) plus the legal acceptance record.
 *
 * The session read from storage (`getSession`) is NOT validated by the server: it only tells
 * the UI who is probably signed in and which rows to ask for. Every authorization decision is
 * made by the database (RLS, `auth.uid()` in the RPCs) and the game server (verified JWT).
 */
import type { AuthChangeEvent, Session as SupabaseSession, User } from '@supabase/supabase-js';
import { log } from '../../core/log';
import { DataError } from '../errors';
import { emailProblem, passwordProblem, usernameProblem, USERNAME_PROBLEM_MESSAGES } from '../rules';
import type { AuthService } from '../services';
import type { LegalConsent, Session, SessionEvent, UsernameCheck, UsernameProblem } from '../types';
import { loadAccount } from './account';
import { toDataError } from './errorMap';
import { legalFromJson } from './mappers';
import type { DataContext } from './context';
import { bool, obj, rows, run, str, strOrNull } from './raw';

export function sessionFromSupabase(session: SupabaseSession | null | undefined): Session | null {
  if (!session) return null;
  const meta = obj(session.user.user_metadata);
  const legal = obj(meta.legal);
  return {
    userId: session.user.id,
    email: session.user.email ?? null,
    username: strOrNull(meta.username),
    accessToken: session.access_token,
    expiresAt: session.expires_at ?? null,
    acceptedTermsVersion: strOrNull(legal.terms_version),
    privacyVersionSeen: strOrNull(meta.privacy_version_seen),
  };
}

/** `user_metadata` copy of the consent (registration-consent.md §5.1). */
export function consentMetadata(consent: LegalConsent, source: 'registration' | 'login_prompt') {
  return {
    legal: {
      terms_version: consent.termsVersion,
      privacy_version: consent.privacyVersion,
      age_confirmed: true,
      accepted_at: new Date().toISOString(),
      source,
    },
    privacy_version_seen: consent.privacyVersion,
  };
}

/** Where the reset e-mail's link leads (`redirectTo`; must be on the project's redirect allow-list). */
export const PASSWORD_RESET_PATH = '/reset-password';

const EVENTS: Partial<Record<AuthChangeEvent, SessionEvent>> = {
  INITIAL_SESSION: 'initial',
  SIGNED_IN: 'signedIn',
  SIGNED_OUT: 'signedOut',
  TOKEN_REFRESHED: 'tokenRefreshed',
  USER_UPDATED: 'userUpdated',
  PASSWORD_RECOVERY: 'passwordRecovery',
  MFA_CHALLENGE_VERIFIED: 'signedIn',
};

const USERNAME_PROBLEMS: readonly UsernameProblem[] = ['required', 'too_short', 'too_long', 'invalid_characters', 'reserved', 'taken', 'rename_too_soon'];

/** `%`, `_` and `\` are wildcards / escape in LIKE; usernames may contain `_`. */
export const likeLiteral = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

export function createAuthService(ctx: DataContext): Required<AuthService> {
  const { db } = ctx;

  async function checkUsername(username: string): Promise<UsernameCheck> {
    const name = username.trim();
    const local = usernameProblem(name);
    if (local) return { username: name, available: false, problem: local };
    return ctx.caps.prefer(
      'rpc.check_username',
      'function',
      async () => {
        const r = obj(await ctx.rpc('check_username', { p_username: name }));
        const problem = USERNAME_PROBLEMS.find((p) => p === r.problem) ?? null;
        return { username: str(r.username, name), available: bool(r.available) && problem === null, problem };
      },
      async () => {
        // TRANSITIONAL: profiles are publicly readable; the unique index decides in the end.
        const found = rows(await run(db.from('profiles').select('id').ilike('username', likeLiteral(name)).limit(1)));
        return found.length ? { username: name, available: false, problem: 'taken' } : { username: name, available: true, problem: null };
      },
    );
  }

  async function currentSession(): Promise<Session | null> {
    const data = await run<{ session: SupabaseSession | null }>(db.auth.getSession());
    return sessionFromSupabase(data.session);
  }

  return {
    getSession: currentSession,

    onSessionChange(listener) {
      const { data } = db.auth.onAuthStateChange((event, session) => {
        // GoTrue awaits its callbacks while holding the session lock: never hand it the
        // listener's promise, or a listener that calls the data layer would deadlock.
        try {
          void listener(sessionFromSupabase(session), EVENTS[event] ?? 'userUpdated');
        } catch (error) {
          log.error('data', 'session listener failed', error);
        }
      });
      return () => data.subscription.unsubscribe();
    },

    async signIn(email, password) {
      const data = await run<{ session: SupabaseSession | null }>(db.auth.signInWithPassword({ email: email.trim(), password }));
      const session = sessionFromSupabase(data.session);
      if (!session) throw new DataError('unauthenticated');
      return session;
    },

    async signUp({ email, password, username, consent }) {
      const name = username.trim();
      if (emailProblem(email)) throw new DataError('invalidEmail', { details: { field: 'email' } });
      const weak = passwordProblem(password);
      if (weak) throw new DataError('weakPassword', { message: weak, details: { field: 'password' } });
      if (consent.ageConfirmed !== true) throw new DataError('validation', { message: 'Please confirm that you are at least 15 and accept the Terms of Service.', details: { field: 'consent' } });
      const check = await checkUsername(name);
      if (!check.available) {
        const problem = check.problem ?? 'taken';
        throw new DataError(problem === 'taken' ? 'usernameTaken' : 'validation', { message: USERNAME_PROBLEM_MESSAGES[problem], details: { field: 'username', problem } });
      }
      const data = await run<{ user: User | null; session: SupabaseSession | null }>(
        db.auth.signUp({ email: email.trim(), password, options: { data: { username: name, ...consentMetadata(consent, 'registration') } } }),
      );
      if (!data.session) {
        // With e-mail confirmation on, an existing address answers with a user without identities.
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new DataError('emailTaken', { details: { field: 'email' } });
        return { session: null, username: name, usernameAdjusted: false };
      }
      // Profile, gold, starter cards and the Starter Deck. If this fails the account still
      // exists and the next `getMyAccount()` completes it, so the sign-up itself succeeded.
      let finalName = name;
      let usernameAdjusted = false;
      try {
        const account = await loadAccount(ctx);
        finalName = account.profile.username || name;
        usernameAdjusted = account.usernameAdjusted || finalName !== name;
      } catch (error) {
        log.warn('data', 'account completion after sign-up failed; it is retried on the next load', error);
      }
      return { session: sessionFromSupabase(data.session), username: finalName, usernameAdjusted };
    },

    checkUsername,

    async acceptLegal(consent) {
      const { recorded, legal } = await ctx.caps.prefer(
        'rpc.accept_terms',
        'function',
        // 2.0: the authoritative, server-stamped record (`legal_acceptances`); answers the new status.
        async () => ({ recorded: true, legal: legalFromJson(await ctx.rpc('accept_terms', { p_terms_version: consent.termsVersion, p_privacy_version: consent.privacyVersion, p_age_confirmed: consent.ageConfirmed })) }),
        async () => ({ recorded: false, legal: null }),
      );
      try {
        // TRANSITIONAL record (and, with 2.0, a convenience copy the game server can read).
        await run(db.auth.updateUser({ data: consentMetadata(consent, 'login_prompt') }));
      } catch (error) {
        if (!recorded) throw error;
        log.warn('data', 'acceptance recorded on the server; metadata copy failed', error);
      }
      try {
        const data = await run<{ session: SupabaseSession | null }>(db.auth.refreshSession());
        const session = sessionFromSupabase(data.session);
        return session && { ...session, legal };
      } catch (error) {
        log.warn('data', 'token refresh after acceptance failed', error);
        const session = await currentSession();
        return session && { ...session, legal };
      }
    },

    async requestPasswordReset(email) {
      if (emailProblem(email)) throw new DataError('invalidEmail', { details: { field: 'email' } });
      const origin = globalThis.location?.origin;
      try {
        await run(db.auth.resetPasswordForEmail(email.trim(), origin ? { redirectTo: `${origin}${PASSWORD_RESET_PATH}` } : {}));
      } catch (error) {
        // Never reveal whether an account uses the address: only failures the player can act on surface.
        const mapped = toDataError(error, 'signIn');
        if (mapped.code === 'network' || mapped.code === 'server' || mapped.code === 'rateLimited' || mapped.code === 'invalidEmail') throw mapped;
        log.warn('data', 'password reset request was not accepted', mapped.code);
      }
    },

    async updatePassword(newPassword) {
      const weak = passwordProblem(newPassword);
      if (weak) throw new DataError('weakPassword', { message: weak, details: { field: 'password' } });
      try {
        await run(db.auth.updateUser({ password: newPassword }));
      } catch (error) {
        const mapped = toDataError(error, 'signIn');
        if (mapped.code === 'unauthenticated') throw new DataError('unauthenticated', { message: 'This password-reset link has expired. Please request a new one.', cause: error });
        throw mapped;
      }
    },

    async markPrivacySeen(version) {
      await run(db.auth.updateUser({ data: { privacy_version_seen: version } }));
    },

    async refreshSession() {
      const data = await run<{ session: SupabaseSession | null }>(db.auth.refreshSession());
      return sessionFromSupabase(data.session);
    },

    async signOut() {
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (!error) return;
      // supabase-js keeps the local session when the logout request fails (offline). Signing
      // out on this device must always work: drop the stored session (emits SIGNED_OUT).
      log.warn('data', 'logout request failed; removing the local session', error);
      const auth = db.auth as unknown as { _removeSession?: () => Promise<void> };
      if (typeof auth._removeSession !== 'function') throw error;
      await auth._removeSession();
    },
  };
}
