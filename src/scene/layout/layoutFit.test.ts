/**
 * The layout against battlefield.png at 1920×1080 (reference scaled ×1.148) and the crowded-row
 * rules: every number here is a screen measurement with the real match camera.
 */
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Side } from '../../domain/types';
import { computeFraming } from '../camera/framing';
import { deckPosition, endTurnPosition, heroPosition, heroPowerPosition, pieceTilt, rowScale, slotPitch, slotX, unitPosition } from './boardLayout';
import { BOARD, HERO, PROPS, TOKEN } from './dimensions';

type P3 = readonly [number, number, number];
type Rect = { x0: number; y0: number; x1: number; y1: number };

function screen(width: number, height: number) {
  const f = computeFraming(width / height);
  const cam = new PerspectiveCamera(f.fov, width / height, 0.1, 500);
  cam.position.set(...f.position);
  cam.lookAt(new Vector3(...f.target));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const px = (p: P3) => {
    const v = new Vector3(...p).project(cam);
    return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
  };
  const rect = (pts: P3[]): Rect => {
    const s = pts.map(px);
    return { x0: Math.min(...s.map((p) => p.x)), y0: Math.min(...s.map((p) => p.y)), x1: Math.max(...s.map((p) => p.x)), y1: Math.max(...s.map((p) => p.y)) };
  };
  return { px, rect };
}

const HD = screen(1920, 1080);
/** The landscape screens the layout must hold on (16:9, 21:9, 4:3, a phone held sideways). */
const SCREENS = ([[1920, 1080], [2560, 1080], [1440, 1080], [844, 390]] as const).map(([w, h]) => ({ name: `${w}×${h}`, ...screen(w, h) }));
type Screen = ReturnType<typeof screen>;

/** Local piece point → world: scaled, tilted about +X (pieceTilt) and lifted, at `at`. */
function placed(piece: 'token' | 'hero', side: Side, at: P3, scale: number, local: P3): P3 {
  const { angle } = pieceTilt(piece, side);
  const r = (piece === 'token' ? TOKEN.diameter : HERO.diameter) / 2;
  const [x, y, z] = local.map((v) => v * scale) as unknown as P3;
  const lift = r * scale * Math.sin(angle);
  return [at[0] + x, at[1] + lift + y * Math.cos(angle) - z * Math.sin(angle), at[2] + y * Math.sin(angle) + z * Math.cos(angle)];
}

const circle = (r: number, y: number): P3[] => Array.from({ length: 48 }, (_, i) => [Math.cos((i / 48) * 2 * Math.PI) * r, y, Math.sin((i / 48) * 2 * Math.PI) * r] as const);

// Token GLB (pieces.token.*, diameter 1.6): frame ±0.8 × 0.22, stat gems, rarity stone on top.
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): P3[] =>
  [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].map((z) => [x, y, z] as const)));
const GEM: P3 = [0.479, 0.276, 0.496];
const GEM_BOX = box(0.32, 0.63, 0.17, 0.27, 0.37, 0.66);
const TOKEN_BODY: P3[] = [...circle(0.8, 0), ...circle(0.8, 0.22), ...GEM_BOX, ...box(-0.61, -0.35, 0.17, 0.27, 0.33, 0.66), [0, 0.26, -0.82]];
// Hero GLB (pieces.hero, built at diameter 1.76): medallion ±0.88 × 0.3, health gem below.
const HERO_GLB = 1.76;
const HERO_BODY: P3[] = [...circle(0.88, 0), ...circle(0.88, 0.3)];
const HERO_HP = box(-0.23, 0.23, 0.24, 0.42, 0.62, 1.04);

function tokenRect(side: Side, index: number, count: number, sc: Screen = HD): Rect {
  return sc.rect(TOKEN_BODY.map((p) => placed('token', side, unitPosition(side, index, count), rowScale(count), p)));
}

function propRects(sc: Screen = HD): Rect[] {
  const prop = ([x, , z]: P3, hx: number, hz: number, h: number) => sc.rect(box(x - hx, x + hx, 0, h, z - hz, z + hz));
  // End Turn: a hexagonal slab lying on the table (pointy left/right, PROPS.endTurnWidth ×
  // endTurnDepth), with room for the label on top.
  const hexagon = ([x, , z]: P3, hx: number, hz: number, h: number) =>
    sc.rect(([[-hx, 0], [-hx / 2, -hz], [hx / 2, -hz], [hx, 0], [hx / 2, hz], [-hx / 2, hz]] as const).flatMap(([dx, dz]) => [[x + dx, 0, z + dz] as const, [x + dx, h, z + dz] as const]));
  // Decks lie flat: deck.glb x −0.76…0.60, z −0.84…0.92 (taken symmetric, either side may face
  // it; ×0.8 deckScale, ×1.2 drawn longer along the table, DeckPile), stack + count up to 0.5.
  return [
    hexagon(endTurnPosition(), PROPS.endTurnWidth / 2, PROPS.endTurnDepth / 2, 0.35),
    prop(deckPosition('self'), 0.76, 0.92, 0.5),
    prop(deckPosition('opponent'), 0.76, 0.92, 0.5),
  ];
}

const overlaps = (a: Rect, b: Rect) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);

describe('layout vs battlefield.png (1920×1080)', () => {
  it('rows: disc centres and stat-gem lines within 10 px', () => {
    for (const [side, centreY, gemY] of [
      ['opponent', 321, 378],
      ['self', 591, 657],
    ] as const) {
      const at = unitPosition(side, 0, 1);
      expect(Math.abs(HD.px(placed('token', side, at, 1, [0, 0.17, 0])).y - centreY)).toBeLessThan(10);
      expect(Math.abs(HD.px(placed('token', side, at, 1, GEM)).y - gemY)).toBeLessThan(10);
    }
  });

  it('reference spacing: 5 opponent units ≈ 254 px, 4 own units ≈ 308 px apart', () => {
    const pitchPx = (side: Side, count: number) => HD.px(unitPosition(side, 1, count)).x - HD.px(unitPosition(side, 0, count)).x;
    expect(Math.abs(pitchPx('opponent', 5) - 254)).toBeLessThan(12);
    expect(Math.abs(pitchPx('self', 4) - 308)).toBeLessThan(12);
  });

  it('heroes at the reference centres and sizes, the own medallion clear of the own gems', () => {
    for (const [side, y, w] of [
      ['opponent', 138, 180],
      ['self', 795, 224],
    ] as const) {
      const s = HERO.diameter / HERO_GLB;
      const body = HD.rect(HERO_BODY.map((p) => placed('hero', side, heroPosition(side), s, p)));
      const centre = HD.px(placed('hero', side, heroPosition(side), s, [0, 0.25, 0]));
      expect(Math.abs(centre.y - y)).toBeLessThan(10);
      expect(Math.abs(body.x1 - body.x0 - w) / w).toBeLessThan(0.05);
    }
    const medallionTop = HD.rect(HERO_BODY.map((p) => placed('hero', 'self', heroPosition('self'), HERO.diameter / HERO_GLB, p))).y0;
    for (let count = 1; count <= BOARD.maxUnits; count += 1) {
      const gem = HD.rect(GEM_BOX.map((p) => placed('token', 'self', unitPosition('self', 0, count), rowScale(count), p)));
      expect(medallionTop).toBeGreaterThan(gem.y1);
    }
  });

  it('End Turn and the decks at the reference positions (±15 px)', () => {
    const centre = ([x, , z]: P3, h: number) => HD.px([x, h, z]);
    const near = (a: { x: number; y: number }, x: number, y: number) => Math.hypot(a.x - x, a.y - y);
    expect(near(centre(endTurnPosition(), 0.26), 1766, 478)).toBeLessThan(15);
    expect(near(centre(deckPosition('opponent'), 0.3), 1756, 302)).toBeLessThan(15);
    expect(near(centre(deckPosition('self'), 0.3), 1779, 715)).toBeLessThan(15);
  });
});

describe('rows of 1–7 units', () => {
  const counts = Array.from({ length: BOARD.maxUnits }, (_, i) => i + 1);
  const sides = ['self', 'opponent'] as const;

  it('are centred, keep frames apart and shrink only when crowded', () => {
    for (const side of sides) {
      for (const count of counts) {
        expect(slotX(0, count, side)).toBeCloseTo(-slotX(count - 1, count, side), 9);
        if (count > 1) expect(slotPitch(count, side)).toBeGreaterThanOrEqual((TOKEN.diameter + BOARD.slotGap) * rowScale(count) - 1e-9);
        expect(slotPitch(count, side)).toBeLessThanOrEqual(side === 'self' ? BOARD.slotPitchSelf : BOARD.slotPitchOpponent);
      }
    }
    expect(counts.map(rowScale)).toEqual([1, 1, 1, 1, 1, BOARD.crowdScale6, BOARD.crowdScale7]);
  });

  it('never put a token on End Turn or a deck (screen rects, every landscape screen)', () => {
    for (const sc of SCREENS) {
      const props = propRects(sc);
      for (const side of sides) {
        for (const count of counts) {
          for (let i = 0; i < count; i += 1) {
            const t = tokenRect(side, i, count, sc);
            for (const p of props) expect(overlaps(t, p), `${sc.name} ${side} ${i + 1}/${count}`).toBe(false);
          }
        }
      }
    }
  });

  it('never cover the opponent hero health', () => {
    const s = HERO.diameter / HERO_GLB;
    for (const sc of SCREENS) {
      const hp = sc.rect(HERO_HP.map((p) => placed('hero', 'opponent', heroPosition('opponent'), s, p)));
      for (const count of counts) {
        for (let i = 0; i < count; i += 1) expect(overlaps(tokenRect('opponent', i, count, sc), hp), `${sc.name} ${i + 1}/${count}`).toBe(false);
      }
    }
  });

  it('keep neighbouring tokens apart on screen', () => {
    for (const sc of SCREENS) {
      for (const side of sides) {
        for (const count of counts) {
          for (let i = 1; i < count; i += 1) expect(tokenRect(side, i, count, sc).x0, `${sc.name} ${side} ${i}/${count}`).toBeGreaterThan(tokenRect(side, i - 1, count, sc).x1);
        }
      }
    }
  });

  it('hero powers stay on screen', () => {
    for (const side of sides) {
      const p = HD.px([heroPowerPosition(side)[0] - 0.27, 0.18, heroPowerPosition(side)[2] - 0.27]);
      expect(p.y).toBeGreaterThan(20);
      expect(p.y).toBeLessThan(1060);
    }
  });
});
