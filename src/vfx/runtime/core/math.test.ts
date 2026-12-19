// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bezier3, clamp01, ease, lerp, smoothstep } from './math';

describe('vfx math', () => {
  it('eases stay within 0…1 and hit both ends', () => {
    for (const kind of ['linear', 'accelerate', 'decelerate'] as const) {
      expect(ease(kind, 0)).toBeCloseTo(0);
      expect(ease(kind, 1)).toBeCloseTo(1);
      for (let t = 0; t <= 1; t += 0.05) {
        const v = ease(kind, t);
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(v).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
    expect(ease('accelerate', 0.5)).toBeLessThan(0.5);
    expect(ease('decelerate', 0.5)).toBeGreaterThan(0.5);
  });

  it('scalar helpers', () => {
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(3)).toBe(1);
    expect(lerp(2, 4, 0.25)).toBe(2.5);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    expect(smoothstep(0, 1, -1)).toBe(0);
  });

  it('cubic Bézier passes through its end points', () => {
    const p0 = { x: 0, y: 0, z: 0 };
    const p3 = { x: 4, y: 0, z: 2 };
    const out = { x: 0, y: 0, z: 0 };
    expect(bezier3(out, p0, { x: 1, y: 2, z: 0 }, { x: 3, y: 2, z: 2 }, p3, 0)).toMatchObject(p0);
    expect(bezier3(out, p0, { x: 1, y: 2, z: 0 }, { x: 3, y: 2, z: 2 }, p3, 1)).toMatchObject(p3);
    expect(bezier3(out, p0, { x: 1, y: 2, z: 0 }, { x: 3, y: 2, z: 2 }, p3, 0.5).y).toBeGreaterThan(1);
  });
});
