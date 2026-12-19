import { useEffect, useRef } from 'react';
import { LoadingScreen } from '../ui/components/StatusScreen';
import { toast } from '../ui/components/toastStore';
import { clearRejoin, discardStartedGame, useRejoinSignal } from './gameSession';
import { navigate } from './router';

export const MATCH_ROUTE = 'match.game';
export const REJOINING_LABEL = 'Rejoining your game\u2026';
export const GAME_GONE_TEXT = 'The game ended while you were away.';

/**
 * Takes a player back into the game the server still holds for them (QA D1). When the app is
 * opened or reloaded on any screen while a game runs (the 30 s reconnect window), the session's
 * first question to the server returns the game (`rejoin` signal of the holder): this shows
 * "Rejoining your game…" and opens the match screen at once, which claims the started game from
 * the holder (no second connection). On the match route itself the match screen rejoins by
 * itself; the label stays until the arena is up. A game that ended moments before (the server
 * keeps it 5 s) is not opened: the player gets "The game ended while you were away." instead.
 */
export function GameRejoin({ routeId, sceneSettled }: { routeId: string | undefined; sceneSettled: boolean }) {
  const rejoin = useRejoinSignal();
  const sentFor = useRef<string | null>(null);

  useEffect(() => {
    if (!rejoin) return;
    if (routeId === MATCH_ROUTE) {
      // The match screen shows the game (or its end) itself; keep the label until the arena is up.
      if (rejoin.over || sceneSettled) {
        sentFor.current = null;
        clearRejoin();
      }
      return;
    }
    if (rejoin.over) {
      discardStartedGame(rejoin.gameId);
      toast({ message: GAME_GONE_TEXT, tone: 'info', key: 'game-gone' });
      clearRejoin();
      return;
    }
    if (sentFor.current === rejoin.gameId) {
      // We opened the match screen and it found nothing to show: it went back to the menu.
      clearRejoin();
      return;
    }
    sentFor.current = rejoin.gameId;
    // The game is live: no unsaved-changes guard may hold the player back (they would lose it).
    navigate(MATCH_ROUTE, undefined, { force: true });
  }, [rejoin, routeId, sceneSettled]);

  if (!rejoin || rejoin.over || routeId === MATCH_ROUTE) return null;
  return <LoadingScreen overlay label={REJOINING_LABEL} />;
}
