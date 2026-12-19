/**
 * The current session as a subscribable value (framework-free; `useSession` reads it).
 *
 * The session comes from local storage and is not validated by the server: use it to decide
 * what to show and which of the player's rows to read, never to authorize anything — the
 * database (RLS, RPCs) and the game server (verified JWT) do that.
 */
import type { Unsubscribe } from '../core/emitter';
import type { AuthService } from './services';
import type { Account, LegalRecordSource, Session, SessionEvent } from './types';

export interface SessionState {
  /** `false` until the stored session has been restored (show a splash, not the login form). */
  ready: boolean;
  session: Session | null;
  /**
   * The session comes from a password-reset link (`passwordRecovery`) and no new password was
   * set yet: show the set-new-password step only, nothing that needs a signed-in player
   * (account load, legal gate). Ends with `userUpdated` (password set) or sign-out / sign-in.
   */
  recovery: boolean;
}

function recoveryAfter(event: SessionEvent, session: Session | null, before: boolean): boolean {
  if (!session) return false;
  if (event === 'passwordRecovery') return true;
  if (event === 'userUpdated' || event === 'signedIn' || event === 'signedOut') return false;
  return before;
}

export class SessionStore {
  private state: SessionState = { ready: false, session: null, recovery: false };
  private readonly listeners = new Set<() => void>();
  private stop: Unsubscribe | null = null;

  constructor(private readonly auth: AuthService) {}

  get(): SessionState {
    return this.state;
  }

  subscribe(listener: () => void): Unsubscribe {
    this.start();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private start(): void {
    if (this.stop) return;
    this.stop = this.auth.onSessionChange((session, event) => this.set({ ready: true, session, recovery: recoveryAfter(event, session, this.state.recovery) }));
    // Some clients emit nothing until a change; read the stored session once as well.
    this.auth
      .getSession()
      .then((session) => {
        if (!this.state.ready) this.set({ ready: true, session, recovery: false });
      })
      .catch(() => {
        if (!this.state.ready) this.set({ ready: true, session: null, recovery: false });
      });
  }

  private set(next: SessionState): void {
    const same = next.ready === this.state.ready && next.recovery === this.state.recovery && next.session?.userId === this.state.session?.userId && next.session?.accessToken === this.state.session?.accessToken && next.session?.acceptedTermsVersion === this.state.session?.acceptedTermsVersion && next.session?.privacyVersionSeen === this.state.session?.privacyVersionSeen;
    if (same) return;
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}

/** What the legal gate compares with the current versions (structurally `LegalSessionInfo`). */
export interface LegalGateInfo {
  acceptedTermsVersion: string | null;
  privacyVersionSeen: string | null;
  /** Present when the server's record decides (2.0): its verdict and the documents' current versions. */
  server?: {
    needsAcceptance: boolean;
    termsVersion: string;
    privacyVersion: string;
    /** An earlier version was accepted (the prompt says "updated"). */
    acceptedBefore: boolean;
  };
}

export type LegalGateDecision =
  /** Nothing to show: signed out, a password-recovery session, or the record is still loading. */
  | { state: 'hidden' }
  /** The record could not be read and may be the server's: block with "try again / log out". */
  | { state: 'unverified' }
  | { state: 'known'; info: LegalGateInfo };

export interface LegalGateInput {
  session: Session | null;
  recovery?: boolean;
  /** The loaded account (`ensure_my_profile` / 1.x profile). */
  account: Account | undefined;
  /** Loading the account failed (or takes too long) and there is no account data. */
  accountFailed: boolean;
  /** Where the acceptance is recorded (`services.features.legalRecord()`). */
  source: LegalRecordSource;
}

/**
 * The legal gate's decision (review findings D3, M2, M3).
 * - 2.0 (`account.legal`): the server's `needsAcceptance` decides, and the prompt shows and
 *   accepts the server's current versions — the client's constants never block a player the
 *   server considers up to date.
 * - 1.x (account without `legal`): the metadata copy is the only record.
 * - Account not readable: the metadata decides only when the 2.0 record is known not to exist;
 *   otherwise the player is blocked until it can be read (never decided by editable metadata).
 */
export function legalGateDecision({ session, recovery = false, account, accountFailed, source }: LegalGateInput): LegalGateDecision {
  if (!session || recovery) return { state: 'hidden' };
  const metadata: LegalGateInfo = { acceptedTermsVersion: session.acceptedTermsVersion, privacyVersionSeen: session.privacyVersionSeen };
  if (account?.legal) {
    const legal = account.legal;
    return {
      state: 'known',
      info: {
        acceptedTermsVersion: legal.termsVersion,
        privacyVersionSeen: session.privacyVersionSeen ?? legal.privacyVersion,
        server: { needsAcceptance: legal.needsAcceptance, termsVersion: legal.currentTermsVersion, privacyVersion: legal.currentPrivacyVersion, acceptedBefore: legal.termsVersion !== null },
      },
    };
  }
  if (account) return { state: 'known', info: metadata };
  if (accountFailed) return source === 'metadata' ? { state: 'known', info: metadata } : { state: 'unverified' };
  return { state: 'hidden' };
}
