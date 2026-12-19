/**
 * Signed distance fields for the number glyph atlas (Felzenszwalb–Huttenlocher exact squared
 * EDT, separable). Pure functions: unit tested without a browser.
 */

const INF = 1e20;

/** 1D squared distance transform of `f` (length n) into `d`. Scratch arrays sized n / n+1. */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q += 1) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k -= 1;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/** In place: grid of 0 (feature) / INF becomes squared distances to the nearest feature. */
function edt2d(grid: Float64Array, w: number, h: number): void {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x += 1) {
    for (let y = 0; y < h; y += 1) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y += 1) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x += 1) grid[y * w + x] = d[x];
  }
}

/**
 * Coverage (0…1 per pixel, e.g. canvas alpha) → signed distance encoded 0…255: 128 on the
 * edge, larger inside, `spread` pixels to either extreme. Uses the anti-aliased coverage for
 * a sub-pixel edge offset.
 */
export function coverageToSdf(coverage: ArrayLike<number>, w: number, h: number, spread: number): Uint8Array {
  const outside = new Float64Array(w * h);
  const inside = new Float64Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const a = coverage[i];
    outside[i] = a >= 0.5 ? 0 : a > 0 ? Math.max(0, 0.5 - a) ** 2 : INF;
    inside[i] = a <= 0.5 ? 0 : a < 1 ? Math.max(0, a - 0.5) ** 2 : INF;
  }
  edt2d(outside, w, h);
  edt2d(inside, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const dist = Math.sqrt(outside[i]) - Math.sqrt(inside[i]); // > 0 outside
    const v = 0.5 - dist / (2 * spread);
    out[i] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  return out;
}
