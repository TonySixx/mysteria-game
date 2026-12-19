import { useCallback, useRef, useState } from 'react';
import { getServices } from '../../data';
import { useMyAccount, useSession } from '../../data/react/hooks';
import { LegalAcceptancePrompt } from '../../legal';
import { go, ROUTES } from '../menu/nav';
import { preloadMatch } from './preload';
import { startErrorNotice, type SessionNotice } from './sessionCopy';
import type { GameStart, GameStartResult, PlaySession } from './sessionTypes';
import { useSessionActions } from './useSessionActions';
import { VersusOverlay } from './VersusOverlay';

/**
 * What both play screens do around `startAIGame` / `findGame`: preload the match, turn a refusal
 * into a notice with its action (retry, Terms prompt then retry, reload, return to game…), and
 * on success show the VS moment, then open the match screen (the session holder hands the game
 * over there).
 */
export function useStartFlow(session: PlaySession | null, flow: 'ai' | 'online') {
  const { session: auth } = useSession();
  const account = useMyAccount(auth !== null);
  const [notice, setNotice] = useState<SessionNotice | null>(null);
  const [started, setStarted] = useState<GameStart | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const retry = useRef<(() => void) | null>(null);

  const run = useCallback(
    async (request: () => Promise<GameStartResult>, again: () => void) => {
      retry.current = again;
      setNotice(null);
      preloadMatch();
      const result = await request();
      if (result.ok) {
        setStarted(result.start);
        return;
      }
      if (result.error.code === 'legalAcceptanceRequired') setLegalOpen(true);
      setNotice(startErrorNotice(result.error, flow));
    },
    [flow],
  );

  const act = useSessionActions(session, { retry: () => retry.current?.(), acceptTerms: () => setLegalOpen(true) });

  const accepted = account.data?.legal?.termsVersion ?? auth?.acceptedTermsVersion ?? null;
  const overlays = (
    <>
      {legalOpen && (
        <LegalAcceptancePrompt
          variant={accepted ? 'update' : 'introduction'}
          onAccept={(consent) => getServices().auth.acceptLegal(consent)}
          onSignOut={() => getServices().auth.signOut()}
          onAccepted={() => {
            setLegalOpen(false);
            setNotice(null);
            retry.current?.();
          }}
        />
      )}
      {started && <VersusOverlay start={started} onDone={() => go(ROUTES.match)} />}
    </>
  );

  return { notice, setNotice, started, run, act, overlays };
}
