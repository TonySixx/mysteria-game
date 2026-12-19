import type { Side } from '../../domain/types';

/**
 * Where the name plates sit, in design px from the hero medallion: the own plate left of the
 * wings (clear of the hand), the opponent's right of their hero power (clear of their secrets).
 * Other pieces that belong to a player (opponent connection, emote bubbles) line up with them.
 */
export const PLATE_OFFSET: Readonly<Record<Side, { dx: number; dy: number }>> = {
  self: { dx: -255, dy: 25 },
  opponent: { dx: 300, dy: 0 },
};
