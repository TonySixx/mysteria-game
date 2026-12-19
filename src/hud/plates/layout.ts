import type { Side } from '../../domain/types';
import type { HudInfo } from '../hudContext';
import { aiLabel } from '../text';

/**
 * Where the name plates sit, in design px from the hero medallion: the own plate left of the
 * wings (clear of the hand), the opponent's right of their hero power (clear of their secrets).
 * Other pieces that belong to a player (opponent connection, emote bubbles) line up with them.
 */
export const PLATE_OFFSET: Readonly<Record<Side, { dx: number; dy: number }>> = {
  self: { dx: -255, dy: 25 },
  opponent: { dx: 300, dy: 0 },
};

/** A plate's sub-line: the AI's difficulty or the player's rank (null = none). */
export function plateDetail(side: Side, info: HudInfo): string | null {
  if (side === 'opponent') {
    if (info.isAIGame) return aiLabel(info.aiDifficulty);
    return info.opponentRank != null ? `Rank ${info.opponentRank}` : null;
  }
  return info.selfRank != null ? `Rank ${info.selfRank}` : null;
}
