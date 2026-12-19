import { useMatch } from '../../match/react/matchContext';
import { useQuality } from '../../quality/qualityStore';
import { heroPortraitKey } from '../board/shared/heroArt';
import { useReadyTask } from '../canvas/readyTasks';
import { prewarmCardBacks } from '../cardBacks/cardBackMaterial';
import { useCardBackMode } from '../cardBacks/useCardBackMaterial';
import type { ArtHandle } from '../textures/cardArtCache';
import { cardArtCache } from '../textures/useCardArt';
import { listModels } from './modelRegistry';
import { BOARD_MODELS } from './sets/board';
import { preloadModels } from './useModel';

/**
 * Starts everything the opening board needs at once, instead of each part asking when it mounts
 * (pieces after the board mounts, art after its token's GLB, the environment after its lazy
 * chunk): every `preload: true` piece, the environment GLBs of the current tier, the portrait and
 * unit art of the opening snapshot at 512, and both players' card backs compiled
 * (`prewarmCardBacks`). Holds the scene's `ready` (ReadyGate) until the backs are compiled; the
 * loads themselves are waited for by the gate.
 */
export function MatchPreload() {
  const controller = useMatch();
  const backMode = useCardBackMode();
  useReadyTask('match preload', async ({ gl, camera }) => {
    const { settings } = useQuality.getState();
    preloadModels(listModels().flatMap((m) => (m.preload ? [m.id] : [])));
    preloadModels([BOARD_MODELS.floor[settings.environmentLod], BOARD_MODELS.ruins[settings.environmentLod], BOARD_MODELS.shards]);

    const snapshot = controller.store.getState().presented;
    const arts = cardArtCache();
    const held: ArtHandle[] = [];
    for (const side of ['self', 'opponent'] as const) {
      const player = snapshot.players[side];
      held.push(arts.acquire(heroPortraitKey(player.hero.image), 512));
      for (const unit of player.board) held.push(arts.acquire(unit.card.image, 512));
    }
    const releaseBacks = await prewarmCardBacks(gl, camera, [snapshot.players.self.cardBack, snapshot.players.opponent.cardBack], { size: 512, mode: backMode });
    return () => {
      releaseBacks();
      for (const handle of held) handle.release();
    };
  });
  return null;
}
