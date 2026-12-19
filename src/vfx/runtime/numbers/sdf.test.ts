// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { coverageToSdf } from './sdf';

describe('coverageToSdf', () => {
  it('is 128 on the edge, higher inside, lower outside, saturating at the spread', () => {
    const w = 32;
    const h = 32;
    const cov = new Float32Array(w * h);
    for (let y = 8; y < 24; y += 1) for (let x = 8; x < 24; x += 1) cov[y * w + x] = 1;
    const sdf = coverageToSdf(cov, w, h, 4);
    expect(sdf[16 * w + 16]).toBe(255); // 8 px inside > spread
    expect(sdf[0]).toBe(0); // far outside
    const edgeIn = sdf[16 * w + 8];
    const edgeOut = sdf[16 * w + 7];
    expect(edgeIn).toBeGreaterThan(128);
    expect(edgeOut).toBeLessThan(128);
    expect(sdf[16 * w + 10]).toBeGreaterThan(edgeIn);
  });
});
