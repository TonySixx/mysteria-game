/**
 * Menu sanctum backdrop: numbers shared with the Blender source
 * (`tools/blender/menu/make_menu_sanctum.py`, keep in sync) and the runtime component.
 * Coordinates are three.js world units (Blender (x, y, z) → three (x, z, −y)); the reference
 * frame is `remake-design/references/C/menu.png` (1672 × 941).
 */

import type { BackdropCardFace } from '../shared/BackdropCard';
import type { ShotSpec } from '../shared/framing';

export const MENU_SANCTUM_PREFIX = 'menu-sanctum';

/** GLB node names (`<prefix>__<part>`) the runtime animates or re-materials. */
export const MENU_NODES = {
  static: `${MENU_SANCTUM_PREFIX}__static`,
  glyphs: `${MENU_SANCTUM_PREFIX}__glyphs`,
  strips: `${MENU_SANCTUM_PREFIX}__strips`,
  blossoms: `${MENU_SANCTUM_PREFIX}__blossoms`,
  lamps: `${MENU_SANCTUM_PREFIX}__lamps`,
  crystal: `${MENU_SANCTUM_PREFIX}__crystal`,
  ring: `${MENU_SANCTUM_PREFIX}__ring`,
  ringGlyphs: `${MENU_SANCTUM_PREFIX}__ringGlyphs`,
} as const;

export type Vec3 = readonly [number, number, number];

/** Camera of the reference shot: level, looking down −Z at the crystal axis. */
export const MENU_CAMERA = {
  position: [0, 3.8, 21.5] as Vec3,
  target: [0, 3.8, 0] as Vec3,
  /** Vertical field of view (degrees) at the reference aspect. */
  fov: 40,
  /** Lens shift in frame HEIGHTS (Blender sensor_fit VERTICAL): dais centre at x 0.60, horizon at y 0.563. */
  shift: [-0.1796, 0.063] as const,
  /** Aspect of the reference frame (menu.png). */
  referenceAspect: 1672 / 941,
  near: 0.5,
  far: 400,
} as const;

/** The reference shot for `frameShot` (responsive framing). */
export const MENU_SHOT: ShotSpec = {
  fov: MENU_CAMERA.fov,
  shift: MENU_CAMERA.shift,
  referenceAspect: MENU_CAMERA.referenceAspect,
  minHalfWidth: 10,
  focusDistance: MENU_CAMERA.position[2] - MENU_CAMERA.target[2],
};

export const CRYSTAL = {
  center: [0, 6.57, 0] as Vec3,
  height: 8.6,
  /** Bob amplitude (m) and period (s). */
  bob: 0.22,
  bobPeriod: 5.5,
  /** Inner-glow pulse period (s). */
  pulsePeriod: 3.2,
} as const;

/** The runestone ring spins about its own local +Y (tilted in the GLB node transform). */
export const RING = {
  /** Seconds per revolution. */
  period: 48,
} as const;

/** Floating cards around the crystal (pieces.card convention: pivot centre, front +Z, top +Y). */
export interface FloatingCardSpec {
  /** Face of the shared 3D card, or null for a card shown from its back. */
  face: BackdropCardFace | null;
  position: Vec3;
  /** Euler angles in degrees, applied Y (yaw) → X (pitch) → Z (roll). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Uniform scale of the card model (1 = 1.5 × 2.1 m body). */
  scale: number;
  /** Bob amplitude (m), period (s), phase (rad). */
  bob: number;
  period: number;
  phase: number;
}

/** Same four slots as `anchor__card0..3` in the GLB (sacred dragon, warrior, chaos lord, card back as in menu.png). */
export const MENU_CARDS: readonly FloatingCardSpec[] = [
  {
    face: { rarity: 'legendary', type: 'unit', art: 'sacred-dragon', name: 'Sacred Dragon', mana: 7, attack: 7, health: 7 },
    position: [1.5, 3.85, 14],
    yaw: -42,
    pitch: -5,
    roll: -7,
    scale: 1.2,
    bob: 0.08,
    period: 6.2,
    phase: 0,
  },
  {
    face: { rarity: 'rare', type: 'unit', art: 'balanced-warrior', name: 'Balanced Warrior', mana: 3, attack: 3, health: 3 },
    position: [-3.2, 4.6, 9.5],
    yaw: 38,
    pitch: -2,
    roll: -4,
    scale: 1.12,
    bob: 0.12,
    period: 5.4,
    phase: 1.7,
  },
  {
    face: { rarity: 'epic', type: 'unit', art: 'chaos-lord', name: 'Chaos Lord', mana: 6, attack: 6, health: 5 },
    position: [-2.35, 9.6, -4.5],
    yaw: 12,
    pitch: 4,
    roll: 3,
    scale: 1.34,
    bob: 0.2,
    period: 7.1,
    phase: 3.1,
  },
  { face: null, position: [7.4, 4.9, 3.5], yaw: -45, pitch: 6, roll: -17, scale: 1.2, bob: 0.14, period: 6.6, phase: 4.4 },
];

/** Grade of the baked sanctum (runtime, see backdropMaterials.ts): contrast, stone detail, violet distance haze. */
export const MENU_GRADE = {
  gamma: 1.3,
  gain: 1.22,
  detail: 2.6,
  detailMean: 0.73,
  hazeColor: '#7A3FD0',
  haze: [22, 34, 0.55] as [number, number, number],
};

/** Palette (linear-light values are derived in code from these sRGB hex colours). */
export const MENU_COLORS = {
  gold: '#E6A23C',
  goldHighlight: '#FFE7A3',
  crystalDeep: '#0A4E66',
  crystalMid: '#22D3D6',
  crystalBright: '#B8FFF6',
  glyphTeal: '#2EE6D6',
  stripViolet: '#A64DFF',
  ringGold: '#FFC93C',
  blossom: '#E83FCB',
  lamp: '#57D4FF',
  haze: '#3A1C7A',
} as const;
