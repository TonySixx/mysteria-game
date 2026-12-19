/**
 * Deterministic placement of the battlefield's void dressing (floating shards, nebula wisps,
 * ambient motes). Everything is derived from the board dimensions, so a re-fitted layout
 * (dimensions.ts) moves the dressing with it. Pure: tested in environmentLayout.test.ts.
 */
import { createRng } from '../../core/rng';
import { BOARD, CARD, HERO, PROPS, TOKEN } from '../layout/dimensions';
import type { QualityTier } from '../../quality/tiers';

// Mirrors tools/blender/board/board_layout.py (gold border → floor edge → rim blocks): rows reach
// at most `rowReach*` (token frame edge) plus the rune ring's overhang.
const rowExtent = Math.max(BOARD.rowReachSelf, BOARD.rowReachOpponent) + (TOKEN.ringDiameter - TOKEN.diameter) / 2;
const goldX = Math.max(BOARD.halfWidth, rowExtent) + 0.12;
const floorSide = goldX + 0.5;
const propsRight = Math.max(PROPS.deckOpponentX, PROPS.deckX) + (CARD.width / 2) * PROPS.deckScale + 0.35;
/** Hero dais radius (HERO_RING_R): clear of a full-size centre token's rune ring. */
const daisR = Math.min(HERO.diameter / 2 + 0.12, HERO.z - BOARD.rowZ - TOKEN.ringDiameter / 2 - 0.02);
/** Floor edge behind each hero: dais + 0.25. */
const floorFront = HERO.z + daisR + 0.25;
const floorBack = HERO.zOpponent + daisR + 0.25;
const RIM = 1.2;
/** The long sides bow outward by this much at the centre line (board_layout.py FLOOR_BULGE). */
const BULGE = 0.35;

/** Extents of the platform including its rim blocks (game units). */
export const PLATFORM = {
  left: -floorSide - BULGE - RIM,
  right: Math.max(floorSide, propsRight, PROPS.endTurnX + PROPS.endTurnWidth / 2 + 0.35) + BULGE + RIM,
  back: -floorBack - RIM - 0.6,
  front: floorFront + RIM,
} as const;

export type ShardKind = 'rock' | 'crystal';

export interface ShardPlacement {
  kind: ShardKind;
  /** Index of the GLB variant (`rock0..4`, `crystal0..2`). */
  variant: number;
  position: [number, number, number];
  /** Euler XYZ, radians. */
  rotation: [number, number, number];
  scale: number;
  /** Idle motion: bob amplitude (units), bob/spin speeds (rad/s), phase. */
  bob: number;
  bobSpeed: number;
  spin: number;
  phase: number;
}

export const SHARD_COUNTS: Record<QualityTier, number> = { low: 10, medium: 18, high: 26 };
export const ROCK_VARIANTS = 5;
export const CRYSTAL_VARIANTS = 3;

/**
 * Shards float in a loose ring around the platform: below its edges, beside it and behind the
 * back ruins, never over the play floor. The first entries are the most visible ones, so a
 * lower tier keeps the composition and only drops the extras.
 */
/**
 * Framed shards first, solved on the 16:9 match camera (remake-design/artgen/board/proj2.py) for
 * the void it shows around the island: the top corners and the top edge behind the back ruins,
 * the left flank and the bottom corners far below the rim (big pieces, seen from high above).
 */
const FRAMED: readonly { kind: ShardKind; variant: number; position: [number, number, number]; scale: number }[] = [
  { kind: 'rock', variant: 1, position: [-10.05, -1.8, -8.0], scale: 1.0 },
  { kind: 'crystal', variant: 1, position: [9.8, -1.9, -8.0], scale: 0.8 },
  { kind: 'rock', variant: 3, position: [4.0, -1.75, -8.5], scale: 0.55 },
  { kind: 'rock', variant: 0, position: [-10.6, -8.5, 0.6], scale: 2.0 },
  { kind: 'rock', variant: 2, position: [11.0, -9.1, 0.1], scale: 2.0 },
  { kind: 'crystal', variant: 2, position: [-10.8, -5.3, -3.2], scale: 1.0 },
  { kind: 'rock', variant: 4, position: [-8.2, -1.45, -8.0], scale: 0.6 },
];

export function shardPlacements(count: number, seed = 0x5eed): ShardPlacement[] {
  const rng = createRng(seed);
  const cx = (PLATFORM.left + PLATFORM.right) / 2;
  const cz = (PLATFORM.back + PLATFORM.front) / 2;
  const rx = (PLATFORM.right - PLATFORM.left) / 2;
  const rz = (PLATFORM.front - PLATFORM.back) / 2;
  const out: ShardPlacement[] = [];
  for (let i = 0; i < count; i++) {
    const framed = FRAMED[i];
    if (framed) {
      out.push({
        ...framed,
        position: [...framed.position],
        rotation: [rng.range(-0.5, 0.5), rng.range(0, Math.PI * 2), rng.range(-0.5, 0.5)],
        bob: rng.range(0.08, 0.16),
        bobSpeed: rng.range(0.35, 0.6),
        spin: rng.range(-0.08, 0.08),
        phase: rng.range(0, Math.PI * 2),
      });
      continue;
    }
    // golden-angle spread around the ellipse, alternating near/far rings
    const a = i * 2.399963 + rng.range(-0.25, 0.25);
    const ring = i % 3 === 0 ? rng.range(1.12, 1.3) : rng.range(1.32, 1.85);
    let x = cx + Math.cos(a) * rx * ring;
    let z = cz + Math.sin(a) * rz * ring;
    const behind = z < PLATFORM.back;
    const inFront = z > PLATFORM.front - 0.5;
    // in front of the platform the camera looks down past its edge: keep those low, out of the hand area
    let y = behind ? rng.range(-1.5, 4.5) : inFront ? rng.range(-6.5, -3) : rng.range(-4.5, 1.5);
    if (inFront) z = Math.min(z, PLATFORM.front + 1.5);
    if (Math.abs(x - cx) < rx && z > PLATFORM.back && z < PLATFORM.front) {
      x = cx + Math.sign(x - cx || 1) * rx * 1.1; // never over the floor
      y = Math.min(y, -1.5);
    }
    const crystal = i % 4 === 1;
    out.push({
      kind: crystal ? 'crystal' : 'rock',
      variant: Math.floor(rng.next() * (crystal ? CRYSTAL_VARIANTS : ROCK_VARIANTS)),
      position: [x, y, z],
      rotation: [rng.range(-0.6, 0.6), rng.range(0, Math.PI * 2), rng.range(-0.6, 0.6)],
      scale: (crystal ? rng.range(0.45, 0.85) : rng.range(0.4, 1.35)) * (ring > 1.5 ? 1.25 : 1),
      bob: rng.range(0.08, 0.22),
      bobSpeed: rng.range(0.35, 0.7),
      spin: rng.range(-0.12, 0.12),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  return out;
}

export interface WispPlacement {
  /** Quadrant of the 2×2 wisp sheet. */
  cell: 0 | 1 | 2 | 3;
  position: [number, number, number];
  scale: number;
  opacity: number;
  drift: number;
  phase: number;
}

export const WISP_COUNTS: Record<QualityTier, number> = { low: 4, medium: 8, high: 10 };

/** Nebula wisps: big additive cards in the void below and behind the platform (mid parallax layer). */
export function wispPlacements(count: number, seed = 0x77157): WispPlacement[] {
  const rng = createRng(seed);
  const out: WispPlacement[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / Math.max(1, count)) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const r = rng.range(15, 22);
    out.push({
      cell: (i % 4) as WispPlacement['cell'],
      position: [Math.cos(a) * r * 1.25, rng.range(-12, -5), Math.sin(a) * r - 4],
      scale: rng.range(12, 20),
      opacity: rng.range(0.28, 0.5),
      drift: rng.range(-0.02, 0.02),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  return out;
}

export const MOTE_COUNTS: Record<QualityTier, number> = { low: 0, medium: 40, high: 70 };

/** Volume the ambient motes drift through (over and around the platform). */
export const MOTE_VOLUME = {
  min: [PLATFORM.left - 2, 0.2, PLATFORM.back - 1] as const,
  max: [PLATFORM.right + 2, 4.5, PLATFORM.front] as const,
};
