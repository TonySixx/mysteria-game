/**
 * World units and fixed board geometry (ARCHITECTURE.md §6.1).
 *
 * 1 world unit = 1 Blender metre. Y is up, the board lies in the XZ plane at y = 0,
 * +Z points toward the local player (bottom of the screen), +X to the right.
 * Every 3D package uses these numbers; GLB pivots are authored to match.
 *
 * The layout reproduces the composition of `references/C/battlefield.png` (scaled ×1.148 to
 * 1920×1080) with the camera of `scene/camera/framing.ts` (fov 30°, tilt 50°; the camera does not
 * depend on the numbers below). Fitted at 1920×1080 (re-fit 2026-12, board review):
 * - rows: token disc centres and stat-gem lines both within 5 px (opponent 325 / 374 px vs 321 /
 *   378, own 594 / 654 vs 591 / 657); tokens ≈ 187 / 210 px wide;
 * - up to 4–5 units use the reference spacing (≈ 254 px opponent, ≈ 308 px own); fuller rows
 *   shrink the pitch and, at 6–7 units, the tokens (`rowScale`) so no token's screen rect meets
 *   End Turn or a deck;
 * - hero medallions (≈ 176 / 228 px) at the reference centres, the own one clear of the own
 *   row's stat gems, the opponent's health gem clear of its row; End Turn and decks at the
 *   reference positions.
 *
 * Use the helpers in `boardLayout.ts` (`slotX`, `unitPosition`, `rowScale`, `heroPosition`,
 * `deckPosition`, `endTurnPosition`); never hard-code a pitch or a row.
 * Tools parse this file (tools/blender/pieces/pieces_lib.py `dims()`, art-board): keep one
 * `key: number,` per line inside `export const X = { … } as const;`.
 */
import type { Side } from '../../domain/types';

export const TOKEN = {
  /** Unit token (round seal) diameter and thickness at row scale 1 (see `rowScale`). */
  diameter: 1.6,
  height: 0.22,
  /** Hover / lift heights. */
  hoverLift: 0.25,
  attackLift: 0.6,
  /** Rune ring under a token (WP-BOARD decal): outer diameter. */
  ringDiameter: 1.84,
  /**
   * Seal tilt toward the camera (rotation about +X, both sides; the rune ring stays flat).
   * Measured on battlefield.png: seal faces read ~0.9 high/wide while the rings under them are
   * strongly foreshortened. 18° gives 0.94 (own row) / 0.88 (opponent row) at the 16:9 camera.
   */
  tiltDeg: 18,
  /** Lift so the tilted front edge stays on the stone: radius × sin(tilt). */
  tiltLift: 0.25,
} as const;

export const HERO = {
  /** Medallion diameter (portrait window + gold ring; the wings extend beyond it). */
  diameter: 1.62,
  height: 0.3,
  /** Own hero distance from the centre line (toward the camera). */
  z: 3.62,
  /** Opponent hero distance from the centre line (the reference is not mirror-symmetric). */
  zOpponent: 3.53,
  /**
   * Hero power offset from the hero toward +X. The reference is not mirror-symmetric: the own
   * orb sits against the medallion, the opponent's further out.
   */
  powerOffsetX: 1.25,
  powerOffsetOpponentX: 1.9,
  powerDiameter: 0.8,
  /**
   * Medallion tilt toward the camera per side (rotation about +X). The far medallion stands
   * almost upright like a portrait, the near one barely tilts (battlefield.png: ~0.94 / ~0.83
   * face ratio; ours 0.91 / 0.90 at the 16:9 camera).
   */
  tiltSelfDeg: 6,
  tiltOpponentDeg: 26,
  /** Lifts so the tilted front edge stays on the stone: radius × sin(tilt). */
  tiltSelfLift: 0.085,
  tiltOpponentLift: 0.355,
} as const;

export const BOARD = {
  /** Own unit row distance from the centre line (toward the camera). */
  rowZ: 1.84,
  /** Opponent unit row distance from the centre line. */
  rowZOpponent: 1.1,
  /** Reference spacing between unit centres (rows of up to 4 own / 5 opponent units). */
  slotPitchSelf: 2.35,
  slotPitchOpponent: 2.18,
  /** Minimum gap between neighbouring token frames when a row compresses (× rowScale). */
  slotGap: 0.12,
  /**
   * How far a row may reach: |x| of the outermost token's frame edge so its screen rect keeps
   * ≥ 6 px from End Turn and the decks (own row) / the opponent deck (opponent row).
   */
  rowReachSelf: 5.07,
  rowReachOpponent: 5.69,
  /** Token scale of crowded rows (whole row, both sides alike; 1 for up to 5 units). */
  crowdScale6: 0.92,
  crowdScale7: 0.85,
  maxUnits: 7,
  /** Play-field half extents (drop area, table size): rows, heroes and props inside. */
  halfWidth: 6.75,
  halfDepth: 4.6,
} as const;

/**
 * Props on the table, at their battlefield.png positions. Decks are asymmetric like the
 * reference: the own deck lies below End Turn beside the own row, the opponent's above it. Mana
 * is NOT a table prop: it is a camera-space HUD bar (bottom-right, opponent's compact bar
 * top-right), owned by WP-BOARD.
 */
export const PROPS = {
  /** Own deck (pile of card backs, card laid portrait, scaled by `deckScale`). */
  deckX: 6.01,
  deckZ: 2.86,
  /** Opponent deck. */
  deckOpponentX: 6.96,
  deckOpponentZ: -1.57,
  deckScale: 0.8,
  /**
   * End Turn slab lying on the table and its footprint with the studs (hexagon, pointy
   * left/right; ≈ 1.2 token diameters wide like battlefield.png, as wide as a 5-unit row
   * allows). The GLB is scaled to it.
   */
  endTurnX: 6.5,
  endTurnZ: 0.62,
  endTurnWidth: 1.95,
  endTurnDepth: 1.85,
} as const;

/**
 * Portrait phones (aspect < 0.9): the board is narrower than a row of 7 plus side props, so
 * End Turn moves beside the own hero power and the decks beside the heroes on the left.
 */
export const PROPS_PORTRAIT = {
  deckX: -4.98,
  deckZ: 3.6,
  deckOpponentX: -4.98,
  deckOpponentZ: -3.39,
  endTurnX: 4.9,
  endTurnZ: 3.6,
} as const;

/** Physical card (hand, inspect, pack opening, deck builder). */
export const CARD = {
  width: 1.5,
  height: 2.1,
  thickness: 0.03,
  cornerRadius: 0.09,
} as const;

/** Row sign: self is toward +Z (near the camera), opponent toward -Z. */
export function sideSign(side: Side): 1 | -1 {
  return side === 'self' ? 1 : -1;
}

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
