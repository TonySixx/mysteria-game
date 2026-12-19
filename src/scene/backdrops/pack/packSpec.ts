/**
 * Runtime contract of the pack-opening assets (WP-ASSET-MENU-PACK); the choreography itself is
 * WP-STORE's. Built by tools/blender/pack/make_pack.py, make_pack_stage.py (dev-only modelled
 * stage) and split_stage.py (the painted stage every tier shows).
 *
 * Tome (`pack.premium` / `pack.basic`, node prefix `pack`), in model space (Y-up): the tome lies
 * on its back, cover toward +Y, top edge toward −Z, spine at −X, 2.0 × 1.9 × 0.28 m, origin = centre of
 * the back board's underside. Parts and pivots (node origin = pivot):
 *
 *   back       back board + spine + the whole cover with its medallion below the tear, static body
 *   pages      page block; the cards rise out of it (anchor `cardEmit`, along +Y)
 *   coverL     torn top-left flap, origin at the outer end of the tear line (x −1.0, y 0.24, z ≈ −0.7);
 *              posePack lifts it and curls it outward
 *   coverR     torn top-right flap, mirrored (x +1.0)
 *   seal       medallion rune disc, origin at its centre (swell/flash; the painted disc stays when hidden)
 *   ribbon0..3 rune ribbons across the seam, origin at the ribbon centre (fly off / dissolve)
 *   glow       light slab between pages and covers (hidden until the seal cracks)
 *   anchors    cardEmit, seal, hingeL, hingeR, fx
 *
 * Stage anchors (`STAGE_ANCHORS`, delivered by PackStage `onAnchors`): `pack` (rest pose of the
 * tome on the painted rune disc — use its position and rotation, scale PACK_SCALE), `cardEmit`,
 * `slot0..4` (reveal positions: 0 centre / best card, 1 left, 2 right, 3 far left, 4 far right —
 * card-back drops; their rotation is a yaw only, a card with it faces the camera), `backDrop`
 * (front-centre presentation point of a dropped card back). The dev-only modelled stage
 * (`pack.stage`, node prefix `pack-stage`) carries the same anchors as GLB nodes.
 */
import type { Rarity } from '../../../domain/types';
import type { BackdropGrade } from '../shared/backdropMaterials';
import type { BackdropCardFace } from '../shared/BackdropCard';
import type { ShotSpec } from '../shared/framing';

type Vec3 = readonly [number, number, number];

export const PACK_PREFIX = 'pack';
export const PACK_STAGE_PREFIX = 'pack-stage';

export const PACK_PARTS = ['back', 'pages', 'coverL', 'coverR', 'seal', 'ribbon0', 'ribbon1', 'ribbon2', 'ribbon3', 'glow'] as const;
export type PackPartName = (typeof PACK_PARTS)[number];

export const packNode = (part: PackPartName): string => `${PACK_PREFIX}__${part}`;
export const stageNode = (part: 'static' | 'runes' | 'inlay' | 'crystals' | 'shards'): string => `${PACK_STAGE_PREFIX}__${part}`;
export const anchorNode = (name: string): string => `anchor__${name}`;

export type PackVariant = 'premium' | 'basic';
export const packModelId = (variant: PackVariant): string => `pack.${variant}`;

/** Scale of the tome on the stage (the GLB is 2.0 × 1.9 m; the reference tome reads larger). */
export const PACK_SCALE = 1.25;

/** Camera focus point of the sealed tome (three axes; PackStage `focus`): the cover centre. */
export const PACK_FOCUS: readonly [number, number, number] = [0, 1.5, 4.4];

/** World y of the painted rune disc's centre at the tome's depth (floor light pool). */
export const STAGE_FLOOR_Y = 0.9;

/**
 * Anchors of the painted stage (three world coordinates; rotations as quaternions [x, y, z, w]).
 * `pack` hovers over the painted rune disc (plate px 835, 762 seen by PACK_CAMERA; the disc centre
 * is `STAGE_FLOOR_Y` at the tome's depth), tilted 38° toward the camera (the medallion reads like the reference); the cards' slots are
 * those of the modelled stage.
 */
export const STAGE_ANCHORS = {
  pack: { position: [0, 1.15, 4.4] as Vec3, quaternion: [0.32557, 0, 0, 0.94552] as const },
  cardEmit: [0, 2.25, 3.9] as Vec3,
  backDrop: [0, 3.9, 7.2] as Vec3,
  slots: [
    { position: [0, 6.15, -0.6] as Vec3, quaternion: [0, 0, 0, 1] as const },
    { position: [-4.3, 5.6, -0.4] as Vec3, quaternion: [0, 0.07846, 0, 0.99692] as const },
    { position: [4.3, 5.6, -0.4] as Vec3, quaternion: [0, -0.07846, 0, 0.99692] as const },
    { position: [-7.9, 4.8, -1.2] as Vec3, quaternion: [0, 0.24192, 0, 0.9703] as const },
    { position: [7.9, 4.8, -1.2] as Vec3, quaternion: [0, -0.24192, 0, 0.9703] as const },
  ],
};

/**
 * Reveal card scale per slot (the card model is 1.5 × 2.1 m body; matches pack-opening.png).
 * Every pack holds 3 cards: slot0 = best card, slot1/2 = the other two; slot3/4 take the
 * occasional card-back drop.
 */
export const SLOT_SCALE = [2.1, 1.8, 1.8, 1.25, 1.25] as const;

/** Camera of pack-opening.png (three coordinates; mirrors make_pack_stage.py). */
export const PACK_CAMERA = {
  position: [0, 2.66, 20.85] as Vec3,
  target: [0, 3.13, 0] as Vec3,
  fov: 28,
  /** Lens shift in frame heights (content moves down), as in make_pack_stage.py. */
  shift: [0, 0.05] as const,
  referenceAspect: 1672 / 941,
  near: 0.5,
  far: 400,
};

export const PACK_SHOT: ShotSpec = {
  fov: PACK_CAMERA.fov,
  shift: PACK_CAMERA.shift,
  referenceAspect: PACK_CAMERA.referenceAspect,
  minHalfWidth: 9.5,
  focusDistance: PACK_CAMERA.position[2] - PACK_CAMERA.target[2],
};

/** Grade of the baked stage (see backdropMaterials.ts). */
export const PACK_GRADE: Partial<BackdropGrade> = {
  gamma: 1.3,
  gain: 1.18,
  detail: 2.4,
  detailMean: 0.73,
  hazeColor: '#3E2788',
  haze: [24, 30, 0.5],
};

export const PACK_COLORS = {
  gold: '#E6A23C',
  rune: '#FFD27A',
  inlay: '#FFC65A',
  crystalDeep: '#0A4E66',
  crystalMid: '#22D3D6',
  crystalBright: '#B8FFF6',
  shard: '#B07CFF',
  burst: '#FFC24A',
  packLight: '#5FE8FF',
  tomeBurst: '#A8FFF4',
  tomeFlare: '#E4FFFF',
};

/** Look of the centre burst per rarity: colour, ray strength, halo strength (common/rare stay modest). */
export const BURST_LOOK: Record<Rarity, { color: string; rays: number; halo: number }> = {
  common: { color: '#9FB4FF', rays: 0, halo: 0.35 },
  uncommon: { color: '#6FE3A0', rays: 0.1, halo: 0.45 },
  rare: { color: '#4DA6FF', rays: 0.3, halo: 0.6 },
  epic: { color: '#B45CFF', rays: 0.75, halo: 0.85 },
  legendary: { color: '#FFB627', rays: 1, halo: 1 },
};

/** Faces of the demo reveal (pack-opening.png; every pack holds 3 cards): best card in the centre. */
export const DEMO_REVEAL: readonly BackdropCardFace[] = [
  { rarity: 'legendary', type: 'unit', art: 'sacred-dragon', name: 'Sacred Dragon', mana: 7, attack: 7, health: 7 },
  { rarity: 'common', type: 'unit', art: 'arcane-wisp', name: 'Arcane Wisp', mana: 1, attack: 1, health: 2 },
  { rarity: 'rare', type: 'unit', art: 'frost-giant', name: 'Frost Giant', mana: 5, attack: 4, health: 6 },
];

/**
 * Presentation pose of a dropped card back (three world coordinates, front-centre, facing the
 * camera) before it settles at slot3 / slot4 with SLOT_SCALE 1.25. Same point as the stage's
 * `anchor__backDrop`.
 */
export const BACK_DROP = { position: [0, 3.9, 7.2] as Vec3, scale: 1.35 };
