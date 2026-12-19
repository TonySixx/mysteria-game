import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { applyLensShift, coverScale, frameShot, type ShotSpec } from './framing';

const SHOT: ShotSpec = { fov: 40, shift: [-0.18, 0.06], referenceAspect: 1672 / 941, minHalfWidth: 10, focusDistance: 21.5 };

describe('frameShot', () => {
  it('keeps the reference shot at the reference aspect and wider', () => {
    expect(frameShot(SHOT, SHOT.referenceAspect)).toEqual({ fov: 40, shiftX: -0.18, shiftY: 0.06 });
    expect(frameShot(SHOT, 2.4)).toEqual({ fov: 40, shiftX: -0.18, shiftY: 0.06 });
  });

  it('fades the horizontal shift out and widens the fov on portrait screens', () => {
    const portrait = frameShot(SHOT, 390 / 844);
    expect(portrait.shiftX).toBeCloseTo(0);
    expect(portrait.shiftY).toBeCloseTo(0.03);
    expect(portrait.fov).toBeGreaterThan(40);
    expect(portrait.fov).toBeLessThanOrEqual(75);
    // the visible half-width at the focus distance reaches minHalfWidth (or the fov cap)
    const halfW = Math.tan((portrait.fov * Math.PI) / 180 / 2) * SHOT.focusDistance * (390 / 844);
    expect(halfW).toBeGreaterThanOrEqual(Math.min(SHOT.minHalfWidth, 7.4) - 1e-6);
  });

  it('changes monotonically between the reference and square', () => {
    const a = frameShot(SHOT, 1.6);
    const b = frameShot(SHOT, 1.2);
    expect(Math.abs(b.shiftX)).toBeLessThan(Math.abs(a.shiftX));
    expect(b.fov).toBeGreaterThanOrEqual(a.fov);
  });
});

describe('coverScale', () => {
  it('crops the plate vertically on wide screens and horizontally on narrow ones', () => {
    expect(coverScale(16 / 9, 16 / 9)).toEqual([1, 1]);
    const wide = coverScale(16 / 9, 21 / 9);
    expect(wide[0]).toBe(1);
    expect(wide[1]).toBeCloseTo(16 / 21);
    const narrow = coverScale(16 / 9, 9 / 16);
    expect(narrow[1]).toBe(1);
    expect(narrow[0]).toBeCloseTo(81 / 256);
  });
});

describe('applyLensShift', () => {
  it('offsets the projection centre by the shift (frame heights)', () => {
    const cam = new PerspectiveCamera(40, 2, 0.5, 100);
    cam.updateProjectionMatrix();
    applyLensShift(cam, 0.1, 0.05);
    expect(cam.projectionMatrix.elements[8]).toBeCloseTo(0.1);
    expect(cam.projectionMatrix.elements[9]).toBeCloseTo(0.1);
  });
});
