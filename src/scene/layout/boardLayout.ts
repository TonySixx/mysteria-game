import type { Side } from '../../domain/types';
import { BOARD, HERO, PROPS, PROPS_PORTRAIT, TOKEN } from './dimensions';

export type Vec3 = readonly [number, number, number];

/** Screen profile chosen by `computeFraming(aspect)`: props move inward on portrait phones. */
export type LayoutProfile = 'landscape' | 'portrait';

/**
 * Token scale of a row of `count` units: 1 up to 5, `BOARD.crowdScale6` / `crowdScale7` when
 * crowded. Applies to the whole row (seal, rune ring, gems, text) on both sides alike; animate
 * toward it when the count changes.
 */
export function rowScale(count: number): number {
  if (count >= 7) return BOARD.crowdScale7;
  if (count === 6) return BOARD.crowdScale6;
  return 1;
}

/**
 * Centre-to-centre spacing of a row of `count` units: the reference spacing per side
 * (`slotPitchSelf` / `slotPitchOpponent`), narrowed when the outermost token would come closer
 * to End Turn or a deck than the row's reach (`rowReachSelf` / `rowReachOpponent`).
 */
export function slotPitch(count: number, side: Side = 'self'): number {
  const wide = side === 'self' ? BOARD.slotPitchSelf : BOARD.slotPitchOpponent;
  if (count <= 1) return wide;
  const reach = side === 'self' ? BOARD.rowReachSelf : BOARD.rowReachOpponent;
  const fit = (reach - (TOKEN.diameter / 2) * rowScale(count)) / ((count - 1) / 2);
  return Math.min(wide, fit);
}

/** X of slot `index` in a centred row of `count` units (re-flows as units come and go). */
export function slotX(index: number, count: number, side: Side = 'self'): number {
  return (index - (count - 1) / 2) * slotPitch(count, side);
}

/** Z of a side's unit row. */
export function rowZ(side: Side): number {
  return side === 'self' ? BOARD.rowZ : -BOARD.rowZOpponent;
}

export function unitPosition(side: Side, index: number, count: number): Vec3 {
  return [slotX(index, count, side), 0, rowZ(side)];
}

/**
 * Where a unit dropped at world X would be inserted into a row of `count` units (0…count).
 * The gap opens under the pointer, so the row preview and the final position agree.
 */
export function insertionIndex(x: number, count: number, side: Side = 'self'): number {
  if (count <= 0) return 0;
  for (let i = 0; i < count; i += 1) {
    if (x < slotX(i, count, side)) return i;
  }
  return count;
}

/** Row positions while a new unit is previewed at `gap` (count + 1 slots, gap left empty). */
export function rowWithGap(side: Side, count: number, gap: number | null): Vec3[] {
  if (gap === null) return Array.from({ length: count }, (_, i) => unitPosition(side, i, count));
  return Array.from({ length: count }, (_, i) => unitPosition(side, i < gap ? i : i + 1, count + 1));
}

/** Z of a side's hero medallion. */
export function heroZ(side: Side): number {
  return side === 'self' ? HERO.z : -HERO.zOpponent;
}

export function heroPosition(side: Side): Vec3 {
  return [0, 0, heroZ(side)];
}

export function heroPowerPosition(side: Side): Vec3 {
  return [side === 'self' ? HERO.powerOffsetX : HERO.powerOffsetOpponentX, 0, heroZ(side)];
}

/** Deck pile position (asymmetric like the reference; see `PROPS`). */
export function deckPosition(side: Side, profile: LayoutProfile = 'landscape'): Vec3 {
  const p = profile === 'portrait' ? PROPS_PORTRAIT : PROPS;
  return side === 'self' ? [p.deckX, 0, p.deckZ] : [p.deckOpponentX, 0, p.deckOpponentZ];
}

export function endTurnPosition(profile: LayoutProfile = 'landscape'): Vec3 {
  const p = profile === 'portrait' ? PROPS_PORTRAIT : PROPS;
  return [p.endTurnX, 0, p.endTurnZ];
}

/** Is a world point over the own half of the table (where cards are dropped to play)? */
export function isOverOwnBoard(x: number, z: number): boolean {
  return Math.abs(x) <= BOARD.halfWidth && z > -0.2 && z < HERO.z - HERO.diameter / 2;
}

export interface PieceTilt {
  /** Rotation about +X in radians (positive leans the top face toward the camera). */
  angle: number;
  /** Raise the piece's base pivot by this much so the front edge does not sink into the stone. */
  lift: number;
}

/** Portrait phones look down more steeply: half the tilt. */
const PORTRAIT_TILT = 0.5;

/**
 * Tilt of a token seal / hero medallion toward the camera (TOKEN.tiltDeg, HERO.tilt*): apply
 * `rotation.x = angle` and `position.y += lift` to the piece (not to its rune ring / shadow).
 */
export function pieceTilt(piece: 'token' | 'hero', side: Side, profile: LayoutProfile = 'landscape'): PieceTilt {
  const deg = piece === 'token' ? TOKEN.tiltDeg : side === 'self' ? HERO.tiltSelfDeg : HERO.tiltOpponentDeg;
  const radius = (piece === 'token' ? TOKEN.diameter : HERO.diameter) / 2;
  const angle = ((profile === 'portrait' ? deg * PORTRAIT_TILT : deg) * Math.PI) / 180;
  return { angle, lift: radius * Math.sin(angle) };
}
