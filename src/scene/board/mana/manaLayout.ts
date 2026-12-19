/**
 * Where the two mana bars sit on screen (pure maths, unit-tested). The bars are camera-space HUD
 * objects (dimensions.ts `PROPS`: mana is not a table prop): the own bar at the bottom right, left
 * of nothing but the screen edge and below the own deck (references/C/battlefield.png), the
 * opponent's smaller bar in the top-right corner, clear of the opponent's name plate (HUD) and deck.
 *
 * Every size is fitted to battlefield.png at 16:9 and expressed as a share of the viewport height,
 * with a phone floor: the counter digits never drop below `MIN_DIGIT_PX` cap height (the board's
 * phone-digit rule, `shared/minText.ts`). Wider screens keep the board size (framing.ts) and let the
 * bars move toward the corners, but never further than `REACH` view heights from the centre, so
 * they stay part of the composition on 21:9 / 32:9.
 *
 * The world pieces they must not cover (decks with their count gems, End Turn) are projected with
 * the same camera `CameraRig` uses (`computeFraming`), so the result depends only on the viewport.
 */
import { PerspectiveCamera, Vector3 } from 'three';
import type { Side } from '../../../domain/types';
import { computeFraming, type Framing } from '../../camera/framing';
import { deckPosition, endTurnPosition, heroPosition, pieceTilt, type LayoutProfile } from '../../layout/boardLayout';
import { CARD, PROPS } from '../../layout/dimensions';
import { DIGIT_EM, MIN_DIGIT_PX } from '../shared/minText';

/** CSS px, origin top-left of the canvas. */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ManaViewport {
  /** Canvas size in CSS px. */
  width: number;
  height: number;
  /** Safe-area insets in CSS px (notches); 0 when absent. */
  safe?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>>;
}

/**
 * `pieces.mana.tray` in model units (tools/blender/pieces/make_props.py `build_mana_tray`; the test
 * pins these numbers against the GLB): gold pill frame, ten sockets left of a counter plate.
 * The model stands upright facing +Z with its base on y = 0.
 */
export const TRAY = {
  minX: -1.835,
  maxX: 1.795,
  height: 0.46,
  /** Base of socket 0 (where a crystal's bottom tip stands) and the socket spacing. */
  socket0X: -1.595,
  socketPitch: 0.27,
  socketY: 0.08,
  socketZ: 0.045,
  /** Centre of the counter plate (anchor__label). */
  labelX: 1.435,
  labelY: 0.23,
  labelZ: 0.05,
} as const;

/**
 * The compact plate (opponent on small screens): one crystal and the counter on a short gold
 * pill built in code (`ManaBar`), same height and language as the tray.
 */
export const COMPACT = {
  minX: -0.62,
  maxX: 0.62,
  height: TRAY.height,
  crystalX: -0.34,
} as const;

/** `pieces.mana.crystal`: base pivot at the bottom tip, 0.2 × 0.3, front crown up to z 0.075. */
export const CRYSTAL = { width: 0.2, height: 0.3 } as const;

export type ManaBarVariant = 'full' | 'compact';

export function plateSize(variant: ManaBarVariant): { minX: number; maxX: number; width: number; height: number } {
  const p = variant === 'full' ? TRAY : COMPACT;
  return { minX: p.minX, maxX: p.maxX, width: p.maxX - p.minX, height: p.height };
}

/**
 * Largest counter: Lilita One caps at 39 % of the plate height (battlefield.png: the "7/10" caps
 * are 22 px on a 57 px plate). Font size (em) in model units.
 */
export const LABEL_FONT_MAX = (TRAY.height * 0.39) / DIGIT_EM;
/** Ink outline of the counter (GameText `outlineWidth`), em on each side. */
export const LABEL_OUTLINE = 0.1;
/** Where the counter fits: the tray's counter plate (right of the chevron), the compact pill's right part. */
export const LABEL_BOX = {
  full: { x: 1.42, width: 0.58 },
  compact: { x: 0.16, width: 0.72 },
} as const;

/** Lilita One advance widths (em) of the counter's glyphs (a test pins them to the vendored TTF). */
export const COUNTER_ADVANCE: Readonly<Record<string, number>> = {
  '0': 0.639,
  '1': 0.406,
  '2': 0.525,
  '3': 0.528,
  '4': 0.598,
  '5': 0.524,
  '6': 0.575,
  '7': 0.5,
  '8': 0.57,
  '9': 0.565,
  '/': 0.573,
};
/** The widest counter the game can show (mana and max mana are 0…10). */
export const WIDEST_COUNTER = '10/10';

/** Width of `text` in em (Lilita One, no kerning). */
export function counterEm(text: string): number {
  let em = 0;
  for (const ch of text) em += COUNTER_ADVANCE[ch] ?? COUNTER_ADVANCE['0'];
  return em;
}

/** Font size (model units) of a counter: as large as the reference, shrunk to fit its box. */
export function labelFont(text: string, variant: ManaBarVariant): number {
  return Math.min(LABEL_FONT_MAX, LABEL_BOX[variant].width / (counterEm(text) + 2 * LABEL_OUTLINE));
}

/**
 * Smallest plate height (CSS px) that keeps the widest counter's digits at the phone floor
 * (`MIN_DIGIT_PX` cap height).
 */
export function minPlatePx(variant: ManaBarVariant): number {
  const capShare = (labelFont(WIDEST_COUNTER, variant) * DIGIT_EM) / plateSize(variant).height;
  return MIN_DIGIT_PX / capShare;
}

/** Fitted to battlefield.png (1672 × 941): shares of the viewport height unless said otherwise. */
export const BAR_LAYOUT = {
  /** Own plate: 57 px of 941. */
  selfHeight: 0.061,
  /** Opponent plate: the same tray at 62 %. */
  opponentHeight: 0.038,
  /** Right edge 0.975 W at 16:9 (= 2.5 % of the width from the edge). */
  edgeShareOfWidth: 0.025,
  minEdgePx: 10,
  /** Own plate bottom at 0.956 H. */
  bottomMargin: 0.044,
  /** Opponent plate top. */
  topMargin: 0.03,
  minMarginPx: 6,
  /** Farthest the right edge may move from the screen centre, in view heights (wide screens). */
  reach: 1.0,
  /** Widest a plate may be, as a share of the viewport width (portrait phones). */
  maxWidthShare: 0.6,
  /** Clearance kept from the pieces and plates it must not touch (CSS px at 1080p, scaled with H). */
  gap: 10,
} as const;

/**
 * The opponent's name plate (HUD, `hud/plates`): anchored at `hero:opponent` lifted 0.3, starting
 * 300 design px to its right, at most max(150 px, 300 u) wide (210 px on viewports at most 520 px
 * tall, `NamePlates.module.css`), about 66 u tall with the detail line (min 38 px). Mirrored here
 * because the scene may not import the HUD; WP-MATCH-HUD is told.
 */
export const OPPONENT_PLATE = {
  lift: 0.3,
  dx: 300,
  maxWidth: 300,
  minWidthPx: 150,
  phoneMaxViewportHeight: 520,
  phoneMaxWidthPx: 210,
  height: 66,
  minHeightPx: 38,
} as const;

/** `--u` of ui/global.css (1 design px in CSS px), as the HUD computes it. */
export function designUnit(width: number, height: number): number {
  if (height > width) return Math.max(0.42, Math.min(width / 1000, height / 1700));
  const u = Math.min(width / 1920, height / 1080);
  return width <= 1100 || height <= 640 ? Math.max(0.42, u) : u;
}

export interface ManaBarPlacement {
  side: Side;
  variant: ManaBarVariant;
  /** The plate on screen (CSS px). */
  rect: ScreenRect;
  /** Plate height on screen (CSS px); the counter's cap height is `LABEL_CAP_SHARE` of it. */
  heightPx: number;
}

export interface ManaLayout {
  self: ManaBarPlacement;
  opponent: ManaBarPlacement;
  /**
   * False only where no spot clears the opponent's name plate at its widest (phones narrower than
   * about 900 px with a name long enough to fill 210 px): the bar then keeps the corner and the
   * plate must stop short of it (`opponentPlateRoom`).
   */
  opponentClear: boolean;
  /** What the bars keep clear of (for tests and the dev lab overlay). */
  keepOut: { self: ScreenRect[]; opponent: ScreenRect[] };
}

const deg = (d: number) => (d * Math.PI) / 180;

/** The match camera for a viewport (same numbers CameraRig applies). */
export function framingCamera(viewport: ManaViewport): { camera: PerspectiveCamera; framing: Framing } {
  const aspect = viewport.width / Math.max(1, viewport.height);
  const framing = computeFraming(aspect);
  const camera = new PerspectiveCamera(framing.fov, aspect, 0.5, 200);
  camera.position.set(...framing.position);
  camera.lookAt(new Vector3(...framing.target));
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return { camera, framing };
}

const scratch = new Vector3();

function projectRect(points: ReadonlyArray<readonly [number, number, number]>, camera: PerspectiveCamera, viewport: ManaViewport): ScreenRect {
  const rect = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y, z] of points) {
    scratch.set(x, y, z).project(camera);
    const sx = ((scratch.x + 1) / 2) * viewport.width;
    const sy = ((1 - scratch.y) / 2) * viewport.height;
    rect.left = Math.min(rect.left, sx);
    rect.right = Math.max(rect.right, sx);
    rect.top = Math.min(rect.top, sy);
    rect.bottom = Math.max(rect.bottom, sy);
  }
  return rect;
}

function boxPoints(cx: number, cz: number, halfX: number, halfZ: number, y0: number, y1: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const dx of [-halfX, halfX]) for (const dz of [-halfZ, halfZ]) for (const y of [y0, y1]) out.push([cx + dx, y, cz + dz]);
  return out;
}

/** Deck pile with its count gem at a corner (radius ~0.3, padded on every corner). */
function deckRect(side: Side, profile: LayoutProfile, camera: PerspectiveCamera, viewport: ManaViewport): ScreenRect {
  const [x, , z] = deckPosition(side, profile);
  const badge = 0.35;
  return projectRect(boxPoints(x, z, (CARD.width * PROPS.deckScale) / 2 + badge, (CARD.height * PROPS.deckScale) / 2 + badge, 0, 0.45), camera, viewport);
}

/** End Turn: the hexagon footprint with its face standing up toward the camera (~1 unit high). */
function endTurnRect(profile: LayoutProfile, camera: PerspectiveCamera, viewport: ManaViewport): ScreenRect {
  const [x, , z] = endTurnPosition(profile);
  return projectRect(boxPoints(x, z, PROPS.endTurnWidth / 2 + 0.1, PROPS.endTurnDepth / 2 + 0.1, 0, 1.05), camera, viewport);
}

/**
 * The HUD's opponent name plate (largest it can get). The `hero:opponent` anchor is the medallion
 * body, which stands raised by its tilt lift (HeroMedallion).
 */
function opponentPlateRect(profile: LayoutProfile, camera: PerspectiveCamera, viewport: ManaViewport): ScreenRect {
  const [x, y, z] = heroPosition('opponent');
  const p = projectRect([[x, y + pieceTilt('hero', 'opponent', profile).lift + OPPONENT_PLATE.lift, z]], camera, viewport);
  const u = designUnit(viewport.width, viewport.height);
  const left = p.left + OPPONENT_PLATE.dx * u;
  const width = viewport.height <= OPPONENT_PLATE.phoneMaxViewportHeight ? OPPONENT_PLATE.phoneMaxWidthPx : Math.max(OPPONENT_PLATE.minWidthPx, OPPONENT_PLATE.maxWidth * u);
  const height = Math.max(OPPONENT_PLATE.minHeightPx, OPPONENT_PLATE.height * u);
  return { left, right: left + width, top: p.top - height / 2, bottom: p.top + height / 2 };
}

export function intersects(a: ScreenRect, b: ScreenRect, gap = 0): boolean {
  return a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;
}

function plateRect(variant: ManaBarVariant, heightPx: number, right: number, anchorY: number, from: 'top' | 'bottom'): ScreenRect {
  const size = plateSize(variant);
  const width = (heightPx * size.width) / size.height;
  const top = from === 'top' ? anchorY : anchorY - heightPx;
  return { left: right - width, right, top, bottom: top + heightPx };
}

function overlapArea(a: ScreenRect, b: ScreenRect, gap: number): number {
  const w = Math.min(a.right, b.right + gap) - Math.max(a.left, b.left - gap);
  const h = Math.min(a.bottom, b.bottom + gap) - Math.max(a.top, b.top - gap);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Placement of both bars for a viewport. Own: the full tray bottom-right. Opponent, first that
 * clears the deck, End Turn and the name plate at its widest: the full tray top-right (at the
 * reference margin, then raised above the plate), the compact plate likewise, the compact plate under
 * the name plate. Where none clears, the corner spot that clears the deck and End Turn and
 * overlaps the widest plate least (`opponentClear` false).
 */
export function computeManaLayout(viewport: ManaViewport): ManaLayout {
  const { width: W, height: H } = viewport;
  const safe = { top: viewport.safe?.top ?? 0, right: viewport.safe?.right ?? 0, bottom: viewport.safe?.bottom ?? 0 };
  const { camera, framing } = framingCamera(viewport);
  const profile = framing.profile;
  const L = BAR_LAYOUT;
  const gap = Math.max(4, (L.gap * H) / 1080);

  const edge = Math.max(L.minEdgePx, L.edgeShareOfWidth * W);
  const right = Math.min(W - safe.right - edge, W / 2 + L.reach * H);

  const keepSelf = [deckRect('self', profile, camera, viewport), endTurnRect(profile, camera, viewport)];
  const keepOpponent = [deckRect('opponent', profile, camera, viewport), opponentPlateRect(profile, camera, viewport), endTurnRect(profile, camera, viewport)];

  // Plate height: the reference share of the view height, never wider than `maxWidthShare` of the
  // screen, never below the phone-digit floor (which wins: legibility first).
  const full = plateSize('full');
  const heightFor = (share: number, variant: ManaBarVariant) => Math.max(minPlatePx(variant), Math.min(share * H, (L.maxWidthShare * W * full.height) / full.width));

  const selfHeight = heightFor(L.selfHeight, 'full');
  const bottom = H - safe.bottom - Math.max(L.minMarginPx, L.bottomMargin * H);
  const self: ManaBarPlacement = { side: 'self', variant: 'full', heightPx: selfHeight, rect: plateRect('full', selfHeight, right, bottom, 'bottom') };

  const top = safe.top + Math.max(L.minMarginPx, L.topMargin * H);
  const edgeTop = safe.top + L.minMarginPx;
  const fullHeight = heightFor(L.opponentHeight, 'full');
  const compactHeight = heightFor(L.opponentHeight, 'compact');
  const [deck, plate, endTurn] = keepOpponent;
  const at = (variant: ManaBarVariant, y: number): ManaBarPlacement => {
    const heightPx = variant === 'full' ? fullHeight : compactHeight;
    return { side: 'opponent', variant, heightPx, rect: plateRect(variant, heightPx, right, y, 'top') };
  };
  // Raised as far as needed to clear the plate's top, but never past the screen-edge margin.
  const abovePlate = (variant: ManaBarVariant) => Math.max(edgeTop, Math.min(top, plate.top - gap - at(variant, top).heightPx - 0.5));
  const candidates = [
    at('full', top),
    at('full', abovePlate('full')),
    at('compact', top),
    at('compact', abovePlate('compact')),
    at('compact', Math.max(top, plate.bottom + gap)),
  ];
  const free = candidates.find((c) => !keepOpponent.some((k) => intersects(c.rect, k, gap)));
  let opponent = free;
  if (!opponent) {
    const beside = candidates.filter((c) => !intersects(c.rect, deck, gap) && !intersects(c.rect, endTurn, gap));
    opponent = (beside.length > 0 ? beside : candidates).reduce((best, c) => (overlapArea(c.rect, plate, gap) < overlapArea(best.rect, plate, gap) ? c : best));
  }

  return { self, opponent, opponentClear: free !== undefined, keepOut: { self: keepSelf, opponent: keepOpponent } };
}

/**
 * How wide the HUD's opponent name plate may grow (CSS px) without reaching the opponent's mana
 * bar: from the plate's left edge to the bar, less the layout gap. Infinity where the plate's band
 * does not meet the bar.
 */
export function opponentPlateRoom(viewport: ManaViewport): number {
  const layout = computeManaLayout(viewport);
  const plate = layout.keepOut.opponent[1];
  const bar = layout.opponent.rect;
  const gap = Math.max(4, (BAR_LAYOUT.gap * viewport.height) / 1080);
  if (bar.top >= plate.bottom + gap || bar.bottom + gap <= plate.top) return Infinity;
  return Math.max(0, bar.left - gap - plate.left);
}

/** The own bar's plate on screen (CSS px): the hand fan keeps its resting cards left of `left`. */
export function manaBarRect(widthPx: number, heightPx: number, side: Side = 'self'): ScreenRect {
  return computeManaLayout({ width: widthPx, height: heightPx })[side].rect;
}

/** Visible height (world units) of the view `distance` in front of a camera with this fov. */
export function viewHeightAt(fovDeg: number, distance: number): number {
  return 2 * distance * Math.tan(deg(fovDeg) / 2);
}

export interface CameraSpacePose {
  /** Position of the plate model's origin in camera space (looking down −Z). */
  x: number;
  y: number;
  z: number;
  /** Uniform scale of the plate model. */
  scale: number;
}

/**
 * Camera-space pose that draws a plate of `variant` exactly over `rect` at `distance` in front of
 * a camera with vertical `fovDeg` (writes into `out`, no allocation).
 */
export function cameraSpacePose(rect: ScreenRect, variant: ManaBarVariant, viewport: ManaViewport, fovDeg: number, distance: number, out: CameraSpacePose): CameraSpacePose {
  const { width: W, height: H } = viewport;
  const viewH = viewHeightAt(fovDeg, distance);
  const viewW = viewH * (W / Math.max(1, H));
  const size = plateSize(variant);
  const scale = ((rect.bottom - rect.top) / H) * viewH / size.height;
  const cx = (rect.left + rect.right) / 2;
  const cy = (rect.top + rect.bottom) / 2;
  const centreX = ((cx / W) * 2 - 1) * (viewW / 2);
  const centreY = (1 - (cy / H) * 2) * (viewH / 2);
  out.x = centreX - scale * ((size.minX + size.maxX) / 2);
  out.y = centreY - scale * (size.height / 2);
  out.z = -distance;
  out.scale = scale;
  return out;
}
