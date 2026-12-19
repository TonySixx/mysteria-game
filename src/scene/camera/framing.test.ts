import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BOARD, HERO, PROPS, PROPS_PORTRAIT, TOKEN } from '../layout/dimensions';
import { deckPosition, endTurnPosition, heroZ, pieceTilt, rowZ, slotX } from '../layout/boardLayout';
import { computeFraming, DESIGN_ASPECT, FRAMING_ANCHOR_Z } from './framing';

function camera(aspect: number) {
  const f = computeFraming(aspect);
  const cam = new PerspectiveCamera(f.fov, aspect, 0.1, 500);
  cam.position.set(...f.position);
  cam.lookAt(new Vector3(...f.target));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return { f, cam };
}

function project(aspect: number, points: Array<readonly [number, number, number]>) {
  const { cam } = camera(aspect);
  return points.map((p) => new Vector3(...p).project(cam));
}

/** Screen fraction from the top (0..1) of an NDC point. */
const fromTop = (v: Vector3) => (1 - v.y) / 2;

function mustSee(profile: 'landscape' | 'portrait'): Array<readonly [number, number, number]> {
  const pts: Array<readonly [number, number, number]> = [];
  for (const side of ['self', 'opponent'] as const) {
    // the widest rows (every count) with their rune rings
    for (let count = 1; count <= BOARD.maxUnits; count += 1) {
      const edge = slotX(count - 1, count, side) + TOKEN.ringDiameter / 2;
      pts.push([-edge, 0.1, rowZ(side)], [edge, 0.1, rowZ(side)]);
    }
    // hero medallions (front and back edge)
    pts.push([0, 0.15, heroZ(side) + HERO.diameter / 2], [0, 0.15, heroZ(side) - HERO.diameter / 2]);
  }
  const deckW = 0.75 * PROPS.deckScale;
  for (const side of ['self', 'opponent'] as const) {
    const [x, , z] = deckPosition(side, profile);
    pts.push([x + Math.sign(x) * deckW, 0.2, z]);
  }
  const [ex, , ez] = endTurnPosition(profile);
  pts.push([ex + Math.sign(ex) * (PROPS.endTurnWidth / 2), 0.3, ez]);
  return pts;
}

describe('camera framing', () => {
  it('matches the reference composition at 16:9 (camera fit points, token size)', () => {
    const [far, near] = project(DESIGN_ASPECT, [
      [0, 0.12, -FRAMING_ANCHOR_Z],
      [0, 0.12, FRAMING_ANCHOR_Z],
    ]);
    expect(fromTop(far)).toBeCloseTo(0.29, 2);
    expect(fromTop(near)).toBeCloseTo(0.535, 2);
    const width = (z: number) => {
      const [a, b] = project(DESIGN_ASPECT, [
        [-TOKEN.diameter / 2, 0.12, z],
        [TOKEN.diameter / 2, 0.12, z],
      ]);
      return ((b.x - a.x) / 2) * 1920;
    };
    // reference tokens ≈ 180 px (opponent row) and ≈ 210 px (own row) at 1920 wide
    expect(width(rowZ('opponent'))).toBeGreaterThan(170);
    expect(width(rowZ('opponent'))).toBeLessThan(195);
    expect(width(rowZ('self'))).toBeGreaterThan(194);
    expect(width(rowZ('self'))).toBeLessThan(218);
  });

  it.each([16 / 9, 21 / 9, 32 / 9, 4 / 3, 16 / 10, 1, 844 / 390])('keeps rows of 7, heroes, decks and End Turn on screen at aspect %f', (aspect) => {
    expect(computeFraming(aspect).profile).toBe('landscape');
    for (const p of project(aspect, mustSee('landscape'))) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it('never zooms in further than 16:9 on wide screens and pulls back on narrow ones', () => {
    const design = computeFraming(DESIGN_ASPECT).distance;
    for (const wide of [21 / 9, 32 / 9, 844 / 390]) expect(computeFraming(wide).distance).toBeCloseTo(design, 6);
    expect(computeFraming(4 / 3).distance).toBeGreaterThan(design);
    expect(computeFraming(16 / 10).distance).toBeGreaterThan(design);
  });

  it('leaves the bottom of the screen for the hand (own hero above it)', () => {
    for (const aspect of [16 / 9, 21 / 9, 4 / 3]) {
      const [heroBottom] = project(aspect, [[0, 0.15, heroZ('self') + HERO.diameter / 2]]);
      expect(fromTop(heroBottom)).toBeLessThan(0.86);
    }
  });

  it.each([
    ['token', 'self', rowZ('self'), TOKEN.diameter / 2],
    ['token', 'opponent', rowZ('opponent'), TOKEN.diameter / 2],
    ['hero', 'self', heroZ('self'), HERO.diameter / 2],
    ['hero', 'opponent', heroZ('opponent'), HERO.diameter / 2],
  ] as const)('tilted %s faces (%s) read almost round like the reference', (piece, side, z, r) => {
    const { angle, lift } = pieceTilt(piece, side);
    // top-face circle of a piece tilted about +X around its base centre, lifted by `lift`
    const ring = Array.from({ length: 64 }, (_, i) => {
      const a = (i / 64) * Math.PI * 2;
      const lx = Math.cos(a) * r;
      const lz = Math.sin(a) * r;
      const y = 0.22;
      return [lx, lift + y * Math.cos(angle) - lz * Math.sin(angle), z + y * Math.sin(angle) + lz * Math.cos(angle)] as const;
    });
    const pts = project(DESIGN_ASPECT, ring);
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    const h = (Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))) / DESIGN_ASPECT;
    expect(h / w).toBeGreaterThan(0.85);
    expect(h / w).toBeLessThan(0.97);
    // the lifted, tilted front edge stays on (not in) the table
    expect(lift - r * Math.sin(angle)).toBeGreaterThanOrEqual(-1e-9);
  });

  it.each([9 / 19.5, 9 / 16, 3 / 4])('portrait %f: steeper profile, full row of 7, props moved inward', (aspect) => {
    const { f } = camera(aspect);
    expect(f.profile).toBe('portrait');
    expect(f.elevation).toBeGreaterThan(computeFraming(DESIGN_ASPECT).elevation);
    for (const p of project(aspect, mustSee('portrait'))) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
    const [heroBottom] = project(aspect, [[0, 0.15, heroZ('self') + HERO.diameter / 2]]);
    expect(fromTop(heroBottom)).toBeLessThan(0.78);
    expect(PROPS_PORTRAIT.endTurnX).toBeLessThan(PROPS.endTurnX);
  });
});
