// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { computeFraming } from '../../camera/framing';
import { DIGIT_EM, MIN_DIGIT_PX } from '../shared/minText';
import {
  BAR_LAYOUT,
  cameraSpacePose,
  computeManaLayout,
  COUNTER_ADVANCE,
  counterEm,
  CRYSTAL,
  intersects,
  LABEL_BOX,
  LABEL_FONT_MAX,
  LABEL_OUTLINE,
  labelFont,
  manaBarRect,
  minPlatePx,
  opponentPlateRoom,
  plateSize,
  TRAY,
  viewHeightAt,
  WIDEST_COUNTER,
  type CameraSpacePose,
  type ManaBarPlacement,
  type ManaBarVariant,
  type ManaViewport,
  type ScreenRect,
} from './manaLayout';

// ---------------------------------------------------------------------------------------------
// Assets the numbers are pinned to.

interface GltfJson {
  nodes: Array<{ name?: string; mesh?: number; translation?: number[] }>;
  meshes: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number> }> }>;
  accessors: Array<{ min?: number[]; max?: number[] }>;
}

function gltfJson(file: string): GltfJson {
  const bytes = readFileSync(fileURLToPath(new URL(`../../../assets/models/pieces/${file}.glb`, import.meta.url)));
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8')) as GltfJson;
}

/** Bounds of the named meshes' POSITION accessors (the pieces have no node transforms on meshes). */
function meshBounds(json: GltfJson, names: string[]): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes.filter((m) => names.includes(m.name ?? ''))) {
    for (const p of mesh.primitives) {
      const a = json.accessors[p.attributes.POSITION];
      for (let k = 0; k < 3; k += 1) {
        min[k] = Math.min(min[k], a.min?.[k] ?? Infinity);
        max[k] = Math.max(max[k], a.max?.[k] ?? -Infinity);
      }
    }
  }
  return { min, max };
}

/** Advance widths (em) of characters in a TrueType font (cmap format 4 + hmtx). */
function ttfAdvances(file: URL, chars: string): Record<string, number> {
  const b = readFileSync(fileURLToPath(file));
  const tables: Record<string, number> = {};
  for (let i = 0; i < b.readUInt16BE(4); i += 1) tables[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(12 + i * 16 + 8);
  const unitsPerEm = b.readUInt16BE(tables.head + 18);
  const hMetrics = b.readUInt16BE(tables.hhea + 34);
  let sub = -1;
  for (let i = 0; i < b.readUInt16BE(tables.cmap + 2); i += 1) {
    const offset = tables.cmap + b.readUInt32BE(tables.cmap + 8 + i * 8);
    if (b.readUInt16BE(offset) === 4) sub = offset;
  }
  const segX2 = b.readUInt16BE(sub + 6);
  const ends = sub + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const ranges = deltas + segX2;
  const glyph = (code: number): number => {
    for (let i = 0; i < segX2 / 2; i += 1) {
      if (code > b.readUInt16BE(ends + i * 2)) continue;
      const start = b.readUInt16BE(starts + i * 2);
      if (code < start) return 0;
      const delta = b.readInt16BE(deltas + i * 2);
      const ro = b.readUInt16BE(ranges + i * 2);
      if (ro === 0) return (code + delta) & 0xffff;
      const g = b.readUInt16BE(ranges + i * 2 + ro + (code - start) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
  const out: Record<string, number> = {};
  for (const ch of chars) out[ch] = b.readUInt16BE(tables.hmtx + Math.min(glyph(ch.charCodeAt(0)), hMetrics - 1) * 4) / unitsPerEm;
  return out;
}

describe('mana pieces and font the layout is built on', () => {
  it('TRAY matches pieces.mana.tray (bounds, socket and label anchors)', () => {
    const json = gltfJson('mana-tray');
    const at = (name: string) => json.nodes.find((n) => n.name === name)?.translation ?? [];
    const bounds = meshBounds(json, ['mana-tray__frame', 'mana-tray__sockets']);
    expect(bounds.min[0]).toBeCloseTo(TRAY.minX, 3);
    expect(bounds.max[0]).toBeCloseTo(TRAY.maxX, 3);
    expect(bounds.min[1]).toBeCloseTo(0, 3);
    expect(bounds.max[1]).toBeCloseTo(TRAY.height, 3);
    for (let i = 0; i < 10; i += 1) {
      const [x, y, z] = at(`anchor__socket${i}`);
      expect(x).toBeCloseTo(TRAY.socket0X + i * TRAY.socketPitch, 3);
      expect(y).toBeCloseTo(TRAY.socketY, 3);
      expect(z).toBeCloseTo(TRAY.socketZ, 3);
    }
    expect(at('anchor__label')).toEqual([expect.closeTo(TRAY.labelX, 3), expect.closeTo(TRAY.labelY, 3), expect.closeTo(TRAY.labelZ, 3)]);
  });

  it('CRYSTAL matches pieces.mana.crystal (base pivot at the bottom tip)', () => {
    const json = gltfJson('mana-crystal');
    const bounds = meshBounds(json, json.meshes.map((m) => m.name ?? ''));
    expect(bounds.max[0] - bounds.min[0]).toBeCloseTo(CRYSTAL.width, 3);
    expect(bounds.min[1]).toBeCloseTo(0, 3);
    expect(bounds.max[1]).toBeCloseTo(CRYSTAL.height, 3);
  });

  it('COUNTER_ADVANCE matches the vendored Lilita One', () => {
    const font = new URL('../../../assets/fonts/lilita-one/LilitaOne-Regular.ttf', import.meta.url);
    const advances = ttfAdvances(font, Object.keys(COUNTER_ADVANCE).join(''));
    for (const [ch, em] of Object.entries(COUNTER_ADVANCE)) expect(advances[ch]).toBeCloseTo(em, 3);
  });
});

// ---------------------------------------------------------------------------------------------
// Counter sizing.

const COUNTERS = Array.from({ length: 11 }, (_, mana) => Array.from({ length: 11 }, (_, max) => `${mana}/${max}`)).flat();
const VARIANTS: ManaBarVariant[] = ['full', 'compact'];

describe('the counter', () => {
  it('fits its box on both plates for every number the game can show', () => {
    for (const variant of VARIANTS) {
      for (const text of COUNTERS) {
        const font = labelFont(text, variant);
        expect(font).toBeLessThanOrEqual(LABEL_FONT_MAX);
        expect(font * (counterEm(text) + 2 * LABEL_OUTLINE)).toBeLessThanOrEqual(LABEL_BOX[variant].width + 1e-9);
      }
    }
  });

  it('is widest at 10/10 (the phone floor is computed from it)', () => {
    const widest = Math.max(...COUNTERS.map(counterEm));
    expect(counterEm(WIDEST_COUNTER)).toBeCloseTo(widest, 9);
  });

  it('keeps the reference size where it fits ("7/10" on the full tray is box-limited, "0/0" is not)', () => {
    expect(labelFont('0/0', 'full')).toBe(LABEL_FONT_MAX);
    expect(labelFont('7/10', 'full')).toBeLessThan(LABEL_FONT_MAX);
    expect(labelFont('7/10', 'full')).toBeGreaterThan(labelFont('10/10', 'full'));
  });
});

// ---------------------------------------------------------------------------------------------
// Placement.

const LANDSCAPE: Array<[number, number]> = [
  [1920, 1080],
  [2560, 1440],
  [1366, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1200],
  [1024, 768],
  [2560, 1080],
  [3440, 1440],
  [3840, 1080],
  [1280, 520],
  [1024, 500],
];
/** Phones held sideways (viewport at most 520 px tall: the HUD's phone plate). */
const PHONES: Array<[number, number]> = [
  [844, 390],
  [932, 430],
  [740, 360],
  [667, 375],
];
const PORTRAIT: Array<[number, number]> = [
  [390, 844],
  [430, 932],
  [768, 1024],
];
const ALL = [...LANDSCAPE, ...PHONES, ...PORTRAIT];

const inside = (r: ScreenRect, w: number, h: number) => r.left >= 0 && r.top >= 0 && r.right <= w + 1e-9 && r.bottom <= h + 1e-9;
const digitCapPx = (p: ManaBarPlacement) => (p.heightPx * labelFont(WIDEST_COUNTER, p.variant) * DIGIT_EM) / plateSize(p.variant).height;
const rectSize = (p: ManaBarPlacement) => ({ w: p.rect.right - p.rect.left, h: p.rect.bottom - p.rect.top });

describe('computeManaLayout', () => {
  it('fits battlefield.png at 16:9: own tray bottom-right, opponent tray top-right at 62 %', () => {
    const { self, opponent } = computeManaLayout({ width: 1920, height: 1080 });
    expect(self.variant).toBe('full');
    expect(self.rect.right).toBeCloseTo(1920 * (1 - BAR_LAYOUT.edgeShareOfWidth), 6);
    expect(self.rect.bottom).toBeCloseTo(1080 * (1 - BAR_LAYOUT.bottomMargin), 6);
    expect(self.heightPx).toBeCloseTo(1080 * BAR_LAYOUT.selfHeight, 6);
    expect(opponent.variant).toBe('full');
    expect(opponent.rect.top).toBeCloseTo(1080 * BAR_LAYOUT.topMargin, 6);
    expect(opponent.heightPx / self.heightPx).toBeCloseTo(0.62, 1);
  });

  it('keeps the plate proportions of each variant', () => {
    for (const [w, h] of ALL) {
      const layout = computeManaLayout({ width: w, height: h });
      for (const p of [layout.self, layout.opponent]) {
        const size = plateSize(p.variant);
        expect(rectSize(p).w / rectSize(p).h).toBeCloseTo(size.width / size.height, 6);
        expect(rectSize(p).h).toBeCloseTo(p.heightPx, 6);
      }
    }
  });

  it.each(ALL)('%i x %i: both bars on screen, apart, digits at the phone floor or larger', (w, h) => {
    const layout = computeManaLayout({ width: w, height: h });
    expect(inside(layout.self.rect, w, h)).toBe(true);
    expect(inside(layout.opponent.rect, w, h)).toBe(true);
    expect(intersects(layout.self.rect, layout.opponent.rect)).toBe(false);
    expect(digitCapPx(layout.self)).toBeGreaterThanOrEqual(MIN_DIGIT_PX - 1e-9);
    expect(digitCapPx(layout.opponent)).toBeGreaterThanOrEqual(MIN_DIGIT_PX - 1e-9);
  });

  it.each(ALL)('%i x %i: own bar clear of the own deck and End Turn', (w, h) => {
    const layout = computeManaLayout({ width: w, height: h });
    for (const k of layout.keepOut.self) expect(intersects(layout.self.rect, k)).toBe(false);
  });

  it.each([...LANDSCAPE, ...PORTRAIT])('%i x %i: opponent bar clear of the deck, End Turn and the widest name plate', (w, h) => {
    const layout = computeManaLayout({ width: w, height: h });
    expect(layout.opponentClear).toBe(true);
    for (const k of layout.keepOut.opponent) expect(intersects(layout.opponent.rect, k)).toBe(false);
  });

  it.each(PHONES)('%i x %i (phone): opponent bar in the top-right corner, clear of the deck and End Turn, room for the name plate', (w, h) => {
    const layout = computeManaLayout({ width: w, height: h });
    const [deck, plate, endTurn] = layout.keepOut.opponent;
    expect(layout.opponent.variant).toBe('compact');
    expect(intersects(layout.opponent.rect, deck)).toBe(false);
    expect(intersects(layout.opponent.rect, endTurn)).toBe(false);
    expect(layout.opponent.rect.top).toBeLessThan(plate.bottom);
    // Where the 210 px plate could reach the bar, the plate keeps at least a 12-character name.
    expect(opponentPlateRoom({ width: w, height: h })).toBeGreaterThanOrEqual(110);
  });

  it('reports where the widest phone plate would reach the bar', () => {
    expect(computeManaLayout({ width: 932, height: 430 }).opponentClear).toBe(true);
    expect(computeManaLayout({ width: 844, height: 390 }).opponentClear).toBe(false);
    expect(opponentPlateRoom({ width: 844, height: 390 })).toBeGreaterThan(180);
    expect(opponentPlateRoom({ width: 1920, height: 1080 })).toBe(Infinity);
  });

  it('stays inside the safe area', () => {
    const viewport: ManaViewport = { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } };
    const { self, opponent } = computeManaLayout(viewport);
    expect(self.rect.right).toBeLessThanOrEqual(844 - 47 - BAR_LAYOUT.minEdgePx);
    expect(self.rect.bottom).toBeLessThanOrEqual(390 - 21 - BAR_LAYOUT.minMarginPx);
    expect(opponent.rect.right).toBeLessThanOrEqual(844 - 47 - BAR_LAYOUT.minEdgePx);
  });

  it('never lets a plate drop below the size that keeps "10/10" at 11 px', () => {
    for (const variant of VARIANTS) {
      const capPx = (minPlatePx(variant) * labelFont(WIDEST_COUNTER, variant) * DIGIT_EM) / plateSize(variant).height;
      expect(capPx).toBeCloseTo(MIN_DIGIT_PX, 9);
    }
  });

  it('manaBarRect is the placement the bars use (the hand fan reads it)', () => {
    for (const [w, h] of ALL) {
      const layout = computeManaLayout({ width: w, height: h });
      expect(manaBarRect(w, h)).toEqual(layout.self.rect);
      expect(manaBarRect(w, h, 'opponent')).toEqual(layout.opponent.rect);
    }
  });
});

describe('cameraSpacePose', () => {
  it('draws the plate exactly over its screen rect', () => {
    for (const [w, h] of ALL) {
      const viewport = { width: w, height: h };
      const fov = computeFraming(w / h).fov;
      const camera = new PerspectiveCamera(fov, w / h, 0.1, 100);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      const layout = computeManaLayout(viewport);
      for (const placement of [layout.self, layout.opponent]) {
        const pose = cameraSpacePose(placement.rect, placement.variant, viewport, fov, 4, { x: 0, y: 0, z: 0, scale: 1 });
        const size = plateSize(placement.variant);
        const toScreen = (px: number, py: number) => {
          const v = new Vector3(pose.x + pose.scale * px, pose.y + pose.scale * py, pose.z).project(camera);
          return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
        };
        const bottomLeft = toScreen(size.minX, 0);
        const topRight = toScreen(size.maxX, size.height);
        expect(bottomLeft.x).toBeCloseTo(placement.rect.left, 3);
        expect(bottomLeft.y).toBeCloseTo(placement.rect.bottom, 3);
        expect(topRight.x).toBeCloseTo(placement.rect.right, 3);
        expect(topRight.y).toBeCloseTo(placement.rect.top, 3);
      }
    }
  });

  it('writes into the given object', () => {
    const out: CameraSpacePose = { x: 0, y: 0, z: 0, scale: 0 };
    const rect = { left: 100, top: 100, right: 300, bottom: 125 };
    expect(cameraSpacePose(rect, 'full', { width: 800, height: 600 }, 40, 4, out)).toBe(out);
    expect(out.z).toBe(-4);
  });

  it('viewHeightAt is the frustum height at a distance', () => {
    expect(viewHeightAt(90, 2)).toBeCloseTo(4, 9);
    expect(viewHeightAt(60, 4)).toBeCloseTo(8 * Math.tan(Math.PI / 6), 9);
  });
});
