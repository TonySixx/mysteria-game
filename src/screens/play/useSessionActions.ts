import { useCallback } from 'react';
import { getServices } from '../../data';
import { toastError } from '../../ui/components/toastStore';
import { go, ROUTES } from '../menu/nav';
import type { PlaySession } from './gameSession';
import type { SessionAction } from './sessionCopy';

/**
 * Runs the action button of a session notice. `retry` and `acceptTerms` need the screen's own
 * handlers (repeat the request, open the Terms prompt); the rest are the same everywhere.
 * `returnToGame` ("Resume game") opens the match screen, which claims the handed-over game or
 * falls back to `session.resumeGame()`.
 */
export function useSessionActions(session: PlaySession | null, handlers: { retry?: () => void; acceptTerms?: () => void } = {}) {
  const { retry, acceptTerms } = handlers;
  return useCallback(
    (action: SessionAction) => {
      switch (action) {
        case 'connect':
          session?.connect();
          return;
        case 'reload':
          window.location.reload();
          return;
        case 'login':
          getServices().auth.signOut().catch(toastError);
          return;
        case 'cancelSearch':
          session?.cancelSearch();
          return;
        case 'returnToGame':
          go(ROUTES.match);
          return;
        case 'retry':
          retry?.();
          return;
        case 'acceptTerms':
          acceptTerms?.();
          return;
        default:
          return;
      }
    },
    [session, retry, acceptTerms],
  );
}
