/**
 * Responsive camera framing (ARCHITECTURE.md §6.4). Pure math, unit tested.
 *
 * Landscape reproduces `references/C/battlefield.png`: fov 30°, tilt 50°, the opponent's unit
 * row at 29 % of the screen height and the own row at 53.5 % (16:9). Those two anchors fix the
 * camera independently of the width, so wider screens (21:9, 32:9, phone landscape) keep exactly
 * the 16:9 board size and show more environment at the sides. Narrower screens (16:10, 4:3,
 * square) pull the camera back along its axis until End Turn, the decks and a full row of 7 fit.
 *
 * Pieces are not flat: token seals and hero medallions lean toward this camera (TOKEN.tiltDeg,
 * HERO.tilt*Deg, `pieceTilt()`), so their faces read almost round (~0.9 high/wide) while the
 * rune rings and the table stay foreshortened, as in the reference. Re-measure the tilts if the
 * elevation changes.
 *
 * Portrait phones get their own profile: steeper tilt and wider lens, both heroes anchored
 * between the opponent's hand (top) and the own hand (bottom 24 %), props moved inward
 * (`PROPS_PORTRAIT`), pulled back when a full row of 7 would not fit the width.
 */
import { BOARD, HERO, PROPS, PROPS_PORTRAIT, TOKEN } from '../layout/dimensions';
import { heroZ, rowZ, type LayoutProfile } from '../layout/boardLayout';

export type FramingProfile = LayoutProfile;

export interface Framing {
  profile: FramingProfile;
  /** Vertical field of view, degrees. */
  fov: number;
  /** Camera tilt above the table plane, degrees (90 = top-down). */
  elevation: number;
  /** Camera → target distance. */
  distance: number;
  position: [number, number, number];
  target: [number, number, number];
}

type Point = readonly [number, number, number];

interface Anchor {
  /** World point (x is ignored: anchors are on the centre line). */
  z: number;
  height: number;
  /** Screen position from the top, 0..1. */
  screenY: number;
}

interface ProfileSpec {
  fov: number;
  elevation: number;
  far: Anchor;
  near: Anchor;
  /** Points that must stay inside |ndc.x| ≤ xMargin (checked for +x and −x). */
  width: readonly Point[];
  xMargin: number;
}

/** Aspect below which the portrait profile is used. */
export const PORTRAIT_BELOW = 0.9;
/** Aspect the landscape composition is designed for. */
export const DESIGN_ASPECT = 16 / 9;

/**
 * Camera fit points: where battlefield.png has its two unit rows (token centres, 0.12 up) on
 * screen. They pin the approved camera and do not follow `BOARD.rowZ*` (the rows are fitted to
 * the reference separately, with this camera).
 */
export const FRAMING_ANCHOR_Z = 1.5;

/** Outermost rune-ring edge a row can reach (`BOARD.rowReach*` + ring overhang). */
const ringOverhang = (TOKEN.ringDiameter - TOKEN.diameter) / 2;
const deckHalfW = 0.75 * PROPS.deckScale;
const deckHalfD = 1.05 * PROPS.deckScale;

function propPoints(p: typeof PROPS | typeof PROPS_PORTRAIT): Point[] {
  const pts: Point[] = [];
  for (const [x, z] of [
    [p.deckX, p.deckZ],
    [p.deckOpponentX, p.deckOpponentZ],
  ] as const) {
    for (const dz of [-deckHalfD, deckHalfD]) pts.push([Math.abs(x) + deckHalfW, 0.25, z + dz]);
  }
  pts.push([Math.abs(p.endTurnX) + PROPS.endTurnWidth / 2, 0.3, p.endTurnZ]);
  return pts;
}

const rowPoints: Point[] = [
  [BOARD.rowReachSelf + ringOverhang, 0.12, rowZ('self')],
  [BOARD.rowReachOpponent + ringOverhang, 0.12, rowZ('opponent')],
];

export const PROFILES: Readonly<Record<FramingProfile, ProfileSpec>> = {
  landscape: {
    fov: 30,
    elevation: 50,
    far: { z: -FRAMING_ANCHOR_Z, height: 0.12, screenY: 0.29 },
    near: { z: FRAMING_ANCHOR_Z, height: 0.12, screenY: 0.535 },
    width: [...rowPoints, ...propPoints(PROPS)],
    xMargin: 0.995,
  },
  portrait: {
    fov: 50,
    elevation: 64,
    far: { z: heroZ('opponent') - HERO.diameter / 2, height: 0.15, screenY: 0.075 },
    near: { z: heroZ('self') + HERO.diameter / 2, height: 0.15, screenY: 0.755 },
    width: [...rowPoints, ...propPoints(PROPS_PORTRAIT)],
    xMargin: 0.97,
  },
};

const deg = (d: number) => (d * Math.PI) / 180;

interface Lens {
  t: number;
  s: number;
  c: number;
}

function lens(spec: ProfileSpec): Lens {
  return { t: Math.tan(deg(spec.fov) / 2), s: Math.sin(deg(spec.elevation)), c: Math.cos(deg(spec.elevation)) };
}

/**
 * Solves camera distance `d` and target z `k` so both anchors land on their screen rows.
 * For a point (h, z): depth = d − h·s − (z − k)·c, ndcY = (h·c − (z − k)·s) / (depth·t);
 * requiring ndcY = n for two anchors gives a 2×2 linear system in (d, k).
 */
function solveAnchors(spec: ProfileSpec, { t, s, c }: Lens): { d: number; k: number } {
  const row = (a: Anchor) => {
    const n = 1 - 2 * a.screenY;
    return { a: n * t, b: n * t * c - s, r: a.height * c - s * a.z + n * t * a.height * s + n * t * c * a.z };
  };
  const p = row(spec.far);
  const q = row(spec.near);
  const det = p.a * q.b - p.b * q.a;
  return { d: (p.r * q.b - p.b * q.r) / det, k: (p.a * q.r - p.r * q.a) / det };
}

/** Aspect = width / height of the canvas. */
export function computeFraming(aspect: number): Framing {
  const profile: FramingProfile = aspect < PORTRAIT_BELOW ? 'portrait' : 'landscape';
  const spec = PROFILES[profile];
  const l = lens(spec);
  const { d: anchored, k } = solveAnchors(spec, l);
  // Pull back along the view axis (target fixed) until every width point fits:
  // |x| ≤ m·t·A·(d − h·s − (z − k)·c)  ⇔  d ≥ |x| / (m·t·A) + h·s + (z − k)·c.
  let distance = anchored;
  for (const [x, h, z] of spec.width) {
    distance = Math.max(distance, Math.abs(x) / (spec.xMargin * l.t * aspect) + h * l.s + (z - k) * l.c);
  }
  return {
    profile,
    fov: spec.fov,
    elevation: spec.elevation,
    distance,
    target: [0, 0, k],
    position: [0, l.s * distance, k + l.c * distance],
  };
}

/** Visible width and height of the view at `distance` in front of the camera (hand plane). */
export function viewSizeAt(framing: Pick<Framing, 'fov'>, aspect: number, distance: number): { width: number; height: number } {
  const height = 2 * distance * Math.tan(deg(framing.fov) / 2);
  return { width: height * aspect, height };
}
