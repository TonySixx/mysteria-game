import type { Side } from '../../domain/types';
import type { HudInfo } from '../hudContext';
import { aiLabel } from '../text';

/**
 * Where the name plates sit, in design px from the hero medallion: the own plate left of the
 * wings, below the own secrets and above the resting hand fan; the opponent's right of their hero
 * power, past their fourth secret (WP-BOARD secretLayout: slots +2.75 and +3.45 right of the hero);
 * phones held sideways pull it back to dx 300 and cap it before the mana bar (NamePlates.module.css).
 * Other pieces that belong to a player (opponent connection, emote bubbles) line up with them.
 */
export const PLATE_OFFSET: Readonly<Record<Side, { dx: number; dy: number }>> = {
  self: { dx: -255, dy: 65 },
  opponent: { dx: 420, dy: 0 },
};

/** A plate's sub-line: the AI's difficulty or the player's rank (null = none). */
export function plateDetail(side: Side, info: HudInfo): string | null {
  if (side === 'opponent') {
    if (info.isAIGame) return aiLabel(info.aiDifficulty);
    return info.opponentRank != null ? `Rank ${info.opponentRank}` : null;
  }
  return info.selfRank != null ? `Rank ${info.selfRank}` : null;
}

/**
 * Anchor the board registers on the hand card that is lifted (hover, press) or held, only while
 * there is one (WP-BOARD). The lifted card reaches over the own plate, so the plate yields meanwhile.
 */
export const HAND_FOCUS_ANCHOR = 'hand:focus';
