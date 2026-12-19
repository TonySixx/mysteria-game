/**
 * World units and fixed board geometry (ARCHITECTURE.md §6.1).
 *
 * 1 world unit = 1 Blender metre. Y is up, the board lies in the XZ plane at y = 0,
 * +Z points toward the local player (bottom of the screen), +X to the right.
 * Every 3D package uses these numbers; GLB pivots are authored to match.
 *
 * The layout reproduces the composition of `references/C/battlefield.png` with the camera of
 * `scene/camera/framing.ts` (fov 30°, tilt 50°): at 1920×1080 a token is ≈ 180 px wide on the
 * opponent's row and ≈ 205 px on the own row, both rows sit where the reference has them, the
 * hero medallions are just above/below them, End Turn and the decks stand at the right edge, and
 * a full row of 7 still fits between them. Tools parse this file (tools/blender/board/
 * board_layout.py): keep one `key: number,` per line inside `export const X = { … } as const;`.
 */
import type { Side } from '../../domain/types';

export const TOKEN = {
  /** Unit token (round seal) diameter and thickness. */
  diameter: 1.6,
  height: 0.22,
  /** Hover / lift heights. */
  hoverLift: 0.25,
  attackLift: 0.6,
  /** Rune ring under a token (WP-BOARD decal): outer diameter, fits inside the slot pitch. */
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
  diameter: 1.75,
  height: 0.3,
  /** Hero row distance from the centre line. */
  z: 3.6,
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
  tiltSelfLift: 0.09,
  tiltOpponentLift: 0.39,
} as const;

export const BOARD = {
  /** Distance between unit centres in a row. */
  slotPitch: 1.9,
  /** Unit row distance from the centre line. */
  rowZ: 1.5,
  maxUnits: 7,
  /** Play-field half extents: a full row of 7 with its rune rings, heroes included. */
  halfWidth: 6.75,
  halfDepth: 4.6,
} as const;

/**
 * Props on the table. Decks are deliberately asymmetric like the reference: the own deck lies
 * beside the own hero, the opponent's beside the opponent's row. End Turn sits on the seam,
 * nudged toward the player. Mana is NOT a table prop: it is a camera-space HUD bar
 * (bottom-right, opponent's compact bar top-right), owned by WP-BOARD.
 */
export const PROPS = {
  /** Own deck (pile of card backs, card laid portrait, scaled by `deckScale`). */
  deckX: 5.95,
  deckZ: 3.25,
  /** Opponent deck. */
  deckOpponentX: 7.2,
  deckOpponentZ: -2.35,
  deckScale: 0.8,
  /** End Turn crystal and its footprint (hexagon, pointy left/right). */
  endTurnX: 6.5,
  endTurnZ: 0.7,
  endTurnWidth: 1.7,
  endTurnDepth: 1.45,
} as const;

/**
 * Portrait phones (aspect < 0.9): the board is narrower than a row of 7 plus side props, so
 * End Turn moves beside the own hero power and the decks beside the heroes on the left.
 */
export const PROPS_PORTRAIT = {
  deckX: -3.35,
  deckZ: 3.6,
  deckOpponentX: -3.35,
  deckOpponentZ: -3.6,
  endTurnX: 3.45,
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
