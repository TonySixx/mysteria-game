/**
 * The current session as a subscribable value (framework-free; `useSession` reads it).
 *
 * The session comes from local storage and is not validated by the server: use it to decide
 * what to show and which of the player's rows to read, never to authorize anything — the
 * database (RLS, RPCs) and the game server (verified JWT) do that.
 */
import type { Unsubscribe } from '../core/emitter';
import type { AuthService } from './services';
import type { Account, Session } from './types';

export interface SessionState {
  /** `false` until the stored session has been restored (show a splash, not the login form). */
  ready: boolean;
  session: Session | null;
}

export class SessionStore {
  private state: SessionState = { ready: false, session: null };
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
    this.stop = this.auth.onSessionChange((session) => this.set({ ready: true, session }));
    // Some clients emit nothing until a change; read the stored session once as well.
    this.auth
      .getSession()
      .then((session) => {
        if (!this.state.ready) this.set({ ready: true, session });
      })
      .catch(() => {
        if (!this.state.ready) this.set({ ready: true, session: null });
      });
  }

  private set(next: SessionState): void {
    const same = next.ready === this.state.ready && next.session?.userId === this.state.session?.userId && next.session?.accessToken === this.state.session?.accessToken && next.session?.acceptedTermsVersion === this.state.session?.acceptedTermsVersion && next.session?.privacyVersionSeen === this.state.session?.privacyVersionSeen;
    if (same) return;
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}

/** What the legal gate compares with the current versions (structurally `LegalSessionInfo`). */
export interface LegalGateInfo {
  acceptedTermsVersion: string | null;
  privacyVersionSeen: string | null;
}

/**
 * The record the legal gate uses (review finding D3). With the 2.0 backend (`account.legal`
 * present) the server's `legal_acceptances` record is authoritative and the user-editable
 * metadata copy is ignored for the Terms; before it, the metadata is the only record.
 * Returns `null` while it is not known yet (account still loading): show nothing then.
 */
export function legalGateInfo(session: Session | null, account: Account | undefined, accountFailed = false): LegalGateInfo | null {
  if (!session) return null;
  if (account?.legal) {
    const legal = account.legal;
    return {
      // Accepted the server's current version, or the version accepted before (null = never).
      acceptedTermsVersion: legal.needsAcceptance ? legal.termsVersion : legal.currentTermsVersion,
      privacyVersionSeen: session.privacyVersionSeen ?? legal.privacyVersion,
    };
  }
  if (account || accountFailed) return { acceptedTermsVersion: session.acceptedTermsVersion, privacyVersionSeen: session.privacyVersionSeen };
  return null;
}
