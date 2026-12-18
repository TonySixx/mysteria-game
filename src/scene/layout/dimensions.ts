/**
 * World units and fixed board geometry (ARCHITECTURE.md §6.1).
 *
 * 1 world unit = 1 Blender metre. Y is up, the board lies in the XZ plane at y = 0,
 * +Z points toward the local player (bottom of the screen), +X to the right.
 * Every 3D package uses these numbers; GLB pivots are authored to match.
 */
import type { Side } from '../../domain/types';

export const TOKEN = {
  /** Unit token (round seal) diameter and thickness. */
  diameter: 1.6,
  height: 0.22,
  /** Hover / lift heights. */
  hoverLift: 0.25,
  attackLift: 0.6,
} as const;

export const HERO = {
  diameter: 2.2,
  height: 0.3,
  /** Hero row distance from the centre line. */
  z: 4.0,
  /** Hero power button offset from the hero (towards +X). */
  powerOffsetX: 2.0,
  powerDiameter: 1.0,
} as const;

export const BOARD = {
  /** Distance between unit centres in a row. */
  slotPitch: 1.9,
  /** Unit row distance from the centre line. */
  rowZ: 1.35,
  maxUnits: 7,
  /** Playable table half extents (for drop detection and the placeholder table). */
  halfWidth: 7.4,
  halfDepth: 5.6,
} as const;

export const PROPS = {
  deckX: 8.2,
  deckZ: 2.4,
  endTurnX: 8.6,
  endTurnZ: 0,
  manaX: -8.2,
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
