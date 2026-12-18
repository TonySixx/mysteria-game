import type { Side } from '../../domain/types';
import { BOARD, HERO, PROPS, sideSign } from './dimensions';

export type Vec3 = readonly [number, number, number];

/** X of slot `index` in a row of `count` units (row is centred, re-flows as units come and go). */
export function slotX(index: number, count: number): number {
  return (index - (count - 1) / 2) * BOARD.slotPitch;
}

export function unitPosition(side: Side, index: number, count: number): Vec3 {
  return [slotX(index, count), 0, BOARD.rowZ * sideSign(side)];
}

/**
 * Where a unit dropped at world X would be inserted into a row of `count` units (0…count).
 * The gap opens under the pointer, so the row preview and the final position agree.
 */
export function insertionIndex(x: number, count: number): number {
  if (count <= 0) return 0;
  for (let i = 0; i < count; i += 1) {
    if (x < slotX(i, count)) return i;
  }
  return count;
}

/** Row positions while a new unit is previewed at `gap` (count + 1 slots, gap left empty). */
export function rowWithGap(side: Side, count: number, gap: number | null): Vec3[] {
  if (gap === null) return Array.from({ length: count }, (_, i) => unitPosition(side, i, count));
  return Array.from({ length: count }, (_, i) => unitPosition(side, i < gap ? i : i + 1, count + 1));
}

export function heroPosition(side: Side): Vec3 {
  return [0, 0, HERO.z * sideSign(side)];
}

export function heroPowerPosition(side: Side): Vec3 {
  return [HERO.powerOffsetX, 0, HERO.z * sideSign(side)];
}

export function deckPosition(side: Side): Vec3 {
  return [PROPS.deckX, 0, PROPS.deckZ * sideSign(side)];
}

export function endTurnPosition(): Vec3 {
  return [PROPS.endTurnX, 0, PROPS.endTurnZ];
}

/** Is a world point over the own half of the table (where cards are dropped to play)? */
export function isOverOwnBoard(x: number, z: number): boolean {
  return Math.abs(x) <= BOARD.halfWidth && z > -0.2 && z < HERO.z - 1.2;
}
