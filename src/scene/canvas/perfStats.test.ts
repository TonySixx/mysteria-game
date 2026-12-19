import { describe, expect, it } from 'vitest';
import { addPass, emptyPass, frameTimes, perfRequested, readRenderInfo } from './perfStats';

describe('perf stats', () => {
  it('adds the counters of one render() and survives non-finite triangle counts', () => {
    const into = emptyPass();
    addPass(into, readRenderInfo({ calls: 2, triangles: 100, points: 0, lines: 0 }), readRenderInfo({ calls: 7, triangles: 400, points: 3, lines: 1 }));
    expect(into).toEqual({ calls: 5, triangles: 300, points: 3, lines: 1 });
    addPass(into, emptyPass(), readRenderInfo({ calls: 1, triangles: Infinity, points: 0, lines: 0 }));
    expect(into.calls).toBe(6);
    expect(into.triangles).toBeNull();
    addPass(into, emptyPass(), readRenderInfo({ calls: 1, triangles: NaN, points: 0, lines: 0 }));
    expect(into.triangles).toBeNull();
  });

  it('reports the mean and the slowest 1 % of frame times', () => {
    const frames = [...Array.from({ length: 99 }, () => 16), 50];
    const { mean, p99 } = frameTimes(frames);
    expect(mean).toBeCloseTo((99 * 16 + 50) / 100, 6);
    expect(p99).toBe(50);
    expect(frameTimes([])).toEqual({ mean: 0, p99: 0 });
  });

  it('is requested with ?perf=1 only', () => {
    expect(perfRequested('?v2=1&perf=1')).toBe(true);
    expect(perfRequested('?v2=1&perf=0')).toBe(false);
    expect(perfRequested('')).toBe(false);
  });
});
