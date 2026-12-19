import { create } from 'zustand';
import { log } from '../core/log';
import type { Session } from '../data/types';

/**
 * Who is signed in, as the shell sees it (route access, LegalGate). Fed by
 * `AuthService.onSessionChange`; the data layer (supabase-js) is imported lazily so the shell
 * chunk and the dev gallery stay small.
 */
export type SessionStatus = 'unknown' | 'signedOut' | 'signedIn';

interface SessionState {
  status: SessionStatus;
  session: Session | null;
}

export const useSession = create<SessionState>()(() => ({ status: 'unknown', session: null }));

let started: Promise<void> | null = null;

function apply(session: Session | null): void {
  useSession.setState({ session, status: session ? 'signedIn' : 'signedOut' });
}

/** Starts following the auth session (idempotent). */
export function startSessionSync(): Promise<void> {
  started ??= import('../data')
    .then(async ({ getServices }) => {
      const auth = getServices().auth;
      auth.onSessionChange(apply);
      apply(await auth.getSession());
    })
    .catch((error: unknown) => {
      log.error('session', 'could not read the session', error);
      apply(null);
    });
  return started;
}
