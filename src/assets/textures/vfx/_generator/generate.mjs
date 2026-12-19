// Generates the VFX textures in `src/assets/textures/vfx/` (WP-VFX-CORE):
//   sprites.png      2048×1024 sprite atlas (R coverage, G heat, B shade), layout in
//                    src/vfx/runtime/textures/atlasLayout.ts
//   sprites-low.png  1024×512 copy for the low quality tier
//   noise.png        256×256 tileable noise (R fbm, G worley F1, B fbm #2, A ridged)
//   ramps.png        256×16 toon colour ramps, one row per RAMP entry
//
// Deterministic (fixed seeds), Node built-ins only:  node src/assets/textures/vfx/_generator/generate.mjs
// Every shape is drawn from signed distance functions and supersampled, so edges are crisp
// and cartoon-like (hard silhouettes, banded heat) rather than photographic.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from './png.mjs';
import { ATLAS, RAMP, RAMP_ROWS, SPRITE } from '../../../../vfx/runtime/textures/atlasLayout.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- math helpers
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const len = (x, y) => Math.hypot(x, y);

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise with `period` lattice cells per tile. */
function valueNoise(x, y, period, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const m = (i) => ((i % period) + period) % period;
  const a = hash2(m(ix), m(iy), seed);
  const b = hash2(m(ix + 1), m(iy), seed);
  const c = hash2(m(ix), m(iy + 1), seed);
  const d = hash2(m(ix + 1), m(iy + 1), seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}

function fbm(x, y, period, seed, octaves = 5) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * valueNoise(x * f, y * f, period * f, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Non-tiling convenience noise in [-1, 1] for shape distortion. */
const n1 = (x, y, seed = 3) => fbm(x + 50, y + 50, 4096, seed, 3) * 2 - 1;

function worley(x, y, period, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let best = 9;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = ix + dx;
      const cy = iy + dy;
      const mx = ((cx % period) + period) % period;
      const my = ((cy % period) + period) % period;
      const px = cx + hash2(mx, my, seed);
      const py = cy + hash2(mx, my, seed + 1);
      best = Math.min(best, len(x - px, y - py));
    }
  }
  return best;
}

// ---------------------------------------------------------------- SDF helpers (p in [-1,1]², y up)
const sdCircle = (x, y, cx, cy, r) => len(x - cx, y - cy) - r;

function sdSegment(x, y, ax, ay, bx, by) {
  const pax = x - ax;
  const pay = y - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return len(pax - bax * h, pay - bay * h);
}

/** Signed distance to a closed polygon [[x,y],…] (negative inside). */
function sdPolygon(x, y, v) {
  let d = (x - v[0][0]) ** 2 + (y - v[0][1]) ** 2;
  let s = 1;
  for (let i = 0, j = v.length - 1; i < v.length; j = i, i += 1) {
    const ex = v[j][0] - v[i][0];
    const ey = v[j][1] - v[i][1];
    const wx = x - v[i][0];
    const wy = y - v[i][1];
    const h = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const bx = wx - ex * h;
    const by = wy - ey * h;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= v[i][1];
    const c2 = y < v[j][1];
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

/** Stroke distance to a polyline. */
function sdPolyline(x, y, pts) {
  let d = 9;
  for (let i = 1; i < pts.length; i += 1) d = Math.min(d, sdSegment(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return d;
}

function sdArc(x, y, cx, cy, r, a0, a1) {
  // distance to a circular arc from angle a0 to a1 (radians, CCW)
  let a = Math.atan2(y - cy, x - cx);
  while (a < a0) a += Math.PI * 2;
  if (a <= a1) return Math.abs(len(x - cx, y - cy) - r);
  const d0 = len(x - (cx + Math.cos(a0) * r), y - (cy + Math.sin(a0) * r));
  const d1 = len(x - (cx + Math.cos(a1) * r), y - (cy + Math.sin(a1) * r));
  return Math.min(d0, d1);
}

// ---------------------------------------------------------------- sprite cells
// Each returns [coverage, heat, shade] in 0..1 for p ∈ [-1,1]² (y up). Coverage should go to
// zero before the cell border so mip levels never bleed into neighbours.

const stroke = (d, w, aa = 0.012) => 1 - smooth(w - aa, w + aa, d);

const cells = {};

cells[SPRITE.glowSoft] = (x, y) => {
  const r = len(x, y);
  const c = Math.exp(-r * r * 5.5) * (1 - smooth(0.82, 0.98, r));
  return [c, Math.pow(c, 1.6), 0];
};

cells[SPRITE.glowToon] = (x, y) => {
  const r = len(x, y);
  // Three hard discs plus a faint halo: a bloom-free "glow" that still reads as cartoon.
  const band = r < 0.3 ? 1 : r < 0.55 ? 0.72 : r < 0.8 ? 0.42 : 0;
  const aaEdge = 1 - smooth(0.78, 0.82, r);
  const halo = Math.exp(-r * r * 4) * 0.18 * (1 - smooth(0.85, 0.98, r));
  const c = Math.max(band * (band > 0 ? 1 : aaEdge), halo);
  return [c, r < 0.3 ? 1 : r < 0.55 ? 0.66 : 0.33, 0];
};

cells[SPRITE.spark] = (x, y) => {
  // Horizontal streak, head at +x: velocity-aligned sparks stretch along their sprite x axis.
  const t = (x + 1) / 2; // 0 tail … 1 head
  const width = 0.05 + 0.2 * Math.pow(t, 1.6) * (1 - smooth(0.88, 1, t));
  const core = Math.exp(-((y / width) ** 2) * 1.6) * smooth(0, 0.35, t) * (1 - smooth(0.9, 0.99, t));
  const head = Math.exp(-(((x - 0.62) / 0.3) ** 2 + (y / 0.2) ** 2) * 1.2);
  const c = clamp(Math.max(core, head * 0.9));
  return [c, clamp(Math.pow(core, 2) * t + head * 0.8), 0];
};

function starRays(x, y, n, sharp, rot = 0) {
  const r = len(x, y);
  const a = Math.atan2(y, x) + rot;
  const k = Math.abs(Math.cos((a * n) / 2));
  const ray = Math.pow(k, sharp) * (1 - smooth(0.2, 0.97, r));
  return { r, ray };
}

cells[SPRITE.star4] = (x, y) => {
  const { r, ray } = starRays(x, y, 4, 60);
  const thin = Math.exp(-Math.min(Math.abs(x), Math.abs(y)) * 22) * (1 - smooth(0.1, 0.95, r));
  const core = Math.exp(-r * r * 30);
  const glow = Math.exp(-r * r * 6) * 0.35;
  const c = clamp(Math.max(ray, thin, core, glow));
  return [c, clamp(core + thin * 0.7 + ray * 0.4), 0];
};

cells[SPRITE.star6] = (x, y) => {
  const { r, ray } = starRays(x, y, 6, 90, Math.PI / 2);
  const core = Math.exp(-r * r * 40);
  const glow = Math.exp(-r * r * 9) * 0.3;
  const c = clamp(Math.max(ray * 0.9, core, glow));
  return [c, clamp(core + ray * 0.5), 0];
};

cells[SPRITE.ember] = (x, y) => {
  const a = Math.atan2(y, x);
  const r = len(x, y);
  const edge = 0.5 + 0.1 * Math.sin(a * 3 + 0.7) + 0.07 * Math.sin(a * 5 + 2.1);
  const d = r - edge;
  const c = 1 - smooth(-0.015, 0.015, d);
  const halo = Math.exp(-r * r * 3.5) * 0.25 * (1 - smooth(0.85, 0.98, r));
  return [Math.max(c, halo), clamp(1 - r / edge), 0];
};

cells[SPRITE.skull] = (x, y) => {
  const cranium = sdCircle(x, y, 0, 0.16, 0.6);
  const jawBox = Math.max(Math.abs(x) - 0.34, Math.abs(y + 0.42) - 0.2) - 0.08;
  let body = Math.min(cranium, jawBox);
  const eyeL = sdCircle(x, y, -0.24, 0.06, 0.17);
  const eyeR = sdCircle(x, y, 0.24, 0.06, 0.17);
  const nose = sdPolygon(x, y, [
    [0, -0.08],
    [-0.08, -0.24],
    [0.08, -0.24],
  ]);
  const teeth = Math.min(Math.abs(x) - 0.004, Math.abs(x - 0.13) - 0.004, Math.abs(x + 0.13) - 0.004);
  const teethCut = Math.max(teeth - 0.02, Math.abs(y + 0.47) - 0.14);
  const holes = Math.min(eyeL, eyeR, nose);
  body = Math.max(body, -holes, -teethCut);
  const cov = 1 - smooth(-0.012, 0.012, body);
  const eyes = 1 - smooth(-0.012, 0.012, Math.min(eyeL, eyeR) + 0.03);
  const shade = clamp(0.55 + 0.45 * (-x * 0.4 + y * 0.8));
  // Eyes are drawn as covered "hot" pixels: the shader lights them up with the ramp's core colour.
  return [Math.max(cov, eyes), eyes, shade];
};

cells[SPRITE.hexShard] = (x, y) => {
  const r = 0.82;
  const verts = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    verts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const d = sdPolygon(x, y, verts);
  const cov = 1 - smooth(-0.012, 0.012, d);
  const edge = smooth(-0.16, -0.02, d);
  const a = Math.atan2(y, x);
  const facet = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 3) % 3;
  return [cov, clamp(edge), [0.95, 0.6, 0.35][facet]];
};

function flame(x, y, frame) {
  const phase = frame * 1.7;
  // Teardrop: a round base low in the cell and a wavy tongue up to the top.
  const yy = y + 0.1;
  const bend = n1(yy * 1.6 - phase, phase, 11) * 0.22 * clamp(yy + 0.6);
  const px = x - bend;
  const base = sdCircle(px, yy, 0, -0.38, 0.46);
  const t = clamp((yy + 0.38) / (1.18 + frame * 0.04));
  const width = 0.46 * Math.pow(1 - t, 0.75 + frame * 0.08);
  const tongue = yy > -0.38 ? Math.abs(px) - width : 9;
  let d = Math.min(base, yy < 0.85 ? tongue : 9);
  // Side licks.
  const lick = sdCircle(px, yy, (frame % 2 ? 0.26 : -0.26), 0.08 + 0.1 * frame, 0.14 - frame * 0.015);
  d = Math.min(d, lick);
  d += n1(x * 3 + phase, y * 3 - phase * 2, 5) * 0.05;
  const cov = 1 - smooth(-0.015, 0.015, d);
  const inner = clamp(-d / 0.34);
  const heat = clamp(inner * (1.15 - 0.55 * t));
  return [cov, heat, 0];
}
for (let f = 0; f < 4; f += 1) cells[SPRITE.flame + f] = (x, y) => flame(x, y, f);

function smoke(x, y, frame) {
  const rng = mulberry(91 + frame);
  const grow = 0.78 + frame * 0.1;
  const blobs = [
    [0, -0.05, 0.42],
    [-0.32, -0.2, 0.3],
    [0.33, -0.18, 0.31],
    [-0.15, 0.25, 0.3],
    [0.2, 0.24, 0.27],
  ].map(([bx, by, br]) => [bx * grow + (rng() - 0.5) * 0.06, by * grow + (rng() - 0.5) * 0.06, br * grow]);
  let d = 9;
  let best = 0;
  for (let i = 0; i < blobs.length; i += 1) {
    const bd = sdCircle(x, y, blobs[i][0], blobs[i][1], blobs[i][2]);
    if (bd < d) {
      d = bd;
      best = i;
    }
  }
  const dissolve = frame * 0.17;
  const noise = (n1(x * 4 + frame * 3, y * 4, 23) * 0.5 + 0.5) * 0.9;
  const hole = frame > 0 ? noise < dissolve + smooth(0.0, -0.5, d) * dissolve * 0.6 : false;
  const cov = (1 - smooth(-0.015, 0.015, d)) * (hole ? 0 : 1);
  const [bx, by, br] = blobs[best];
  const nx = (x - bx) / br;
  const ny = (y - by) / br;
  const shade = clamp(0.5 + 0.55 * (-nx * 0.45 + ny * 0.75));
  return [cov, clamp(-d / 0.3) * 0.3, shade];
}
for (let f = 0; f < 4; f += 1) cells[SPRITE.smoke + f] = (x, y) => smoke(x, y, f);

/** Faceted crystal: polygon outline, a ridge line from `ridgeA` to `ridgeB` splits light/dark. */
function crystal(x, y, poly, ridgeA, ridgeB) {
  const d = sdPolygon(x, y, poly);
  const cov = 1 - smooth(-0.012, 0.012, d);
  const side = (ridgeB[0] - ridgeA[0]) * (y - ridgeA[1]) - (ridgeB[1] - ridgeA[1]) * (x - ridgeA[0]);
  const ridge = sdSegment(x, y, ridgeA[0], ridgeA[1], ridgeB[0], ridgeB[1]);
  const shade = side > 0 ? 0.92 : 0.5;
  const edge = Math.max(smooth(-0.09, -0.01, d), 1 - smooth(0.0, 0.035, ridge));
  return [cov, clamp(edge), shade];
}

cells[SPRITE.iceShardA] = (x, y) =>
  crystal(
    x,
    y,
    [
      [0.02, 0.96],
      [0.3, 0.12],
      [0.14, -0.8],
      [-0.12, -0.84],
      [-0.28, 0.05],
    ],
    [0.02, 0.96],
    [0.0, -0.82],
  );

cells[SPRITE.iceShardB] = (x, y) =>
  crystal(
    x,
    y,
    [
      [-0.05, 0.95],
      [0.2, 0.42],
      [0.17, -0.55],
      [0.0, -0.92],
      [-0.18, -0.5],
      [-0.22, 0.4],
    ],
    [-0.05, 0.95],
    [0.0, -0.92],
  );

cells[SPRITE.crystalA] = (x, y) =>
  crystal(
    x,
    y,
    [
      [-0.1, 0.78],
      [0.62, 0.2],
      [0.35, -0.62],
      [-0.55, -0.4],
    ],
    [-0.1, 0.78],
    [0.35, -0.62],
  );

cells[SPRITE.crystalB] = (x, y) =>
  crystal(
    x,
    y,
    [
      [0.0, 0.85],
      [0.5, 0.35],
      [0.42, -0.5],
      [0.0, -0.8],
      [-0.45, -0.45],
      [-0.5, 0.3],
    ],
    [0.0, 0.85],
    [0.0, -0.8],
  );

cells[SPRITE.snowflake] = (x, y) => {
  let d = 9;
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    d = Math.min(d, sdSegment(x, y, 0, 0, ca * 0.82, sa * 0.82));
    for (const t of [0.38, 0.6]) {
      const bx = ca * t;
      const by = sa * t;
      const l = 0.22 * (1 - t * 0.6);
      for (const s of [-1, 1]) {
        const ba = a + s * 0.75;
        d = Math.min(d, sdSegment(x, y, bx, by, bx + Math.cos(ba) * l, by + Math.sin(ba) * l));
      }
    }
  }
  const cov = Math.max(stroke(d, 0.055), Math.exp(-(len(x, y) ** 2) * 18) * 0.8);
  return [cov, clamp(1 - d / 0.055) * 0.8, 0.8];
};

cells[SPRITE.feather] = (x, y) => {
  // Shaft from bottom-left to top-right with a slight curve; vane on both sides.
  const t = clamp((x + y + 1.3) / 2.6);
  const sx = mix(-0.65, 0.62, t);
  const sy = mix(-0.75, 0.7, t) + Math.sin(t * Math.PI) * 0.1;
  const along = (x - sx) * -0.7 + (y - sy) * 0.7;
  const width = 0.3 * Math.sin(clamp((t - 0.08) / 0.92) * Math.PI) ** 0.7;
  const notch = Math.sin(t * 28) > 0.82 && t > 0.3 ? 0.06 : 0;
  const vane = Math.abs(along) - (width - notch);
  const shaft = sdSegment(x, y, -0.7, -0.8, 0.62, 0.7);
  const d = Math.min(vane, shaft - 0.025);
  const cov = (1 - smooth(-0.012, 0.012, d)) * (t > 0.02 && t < 0.99 ? 1 : 0);
  const shade = along > 0 ? 0.95 : 0.65;
  return [cov, shaft < 0.03 ? 1 : 0.3, shaft < 0.03 ? 0.4 : shade];
};

cells[SPRITE.leaf] = (x, y) => {
  // Lens between two circles, tilted, with a midrib and side veins.
  const a = -0.7;
  const rx = x * Math.cos(a) - y * Math.sin(a);
  const ry = x * Math.sin(a) + y * Math.cos(a);
  const d1 = sdCircle(rx, ry, 0, -0.62, 1.0);
  const d2 = sdCircle(rx, ry, 0, 0.62, 1.0);
  const lens = Math.max(d1, d2);
  const stem = Math.max(Math.abs(ry) - 0.02, Math.abs(rx + 0.95) - 0.16);
  const d = Math.min(lens, stem);
  const cov = 1 - smooth(-0.012, 0.012, d);
  const rib = Math.abs(ry) < 0.025;
  const vein = Math.abs(Math.sin((rx - Math.abs(ry) * 0.8) * 9)) < 0.12 && Math.abs(ry) < 0.3;
  const shade = rib || vein ? 0.45 : ry > 0 ? 0.95 : 0.75;
  return [cov, 0.2, shade];
};

cells[SPRITE.rock] = (x, y) => {
  const poly = [
    [-0.1, 0.7],
    [0.45, 0.5],
    [0.68, -0.05],
    [0.4, -0.58],
    [-0.25, -0.66],
    [-0.62, -0.2],
    [-0.55, 0.38],
  ];
  const d = sdPolygon(x, y, poly);
  const cov = 1 - smooth(-0.012, 0.012, d);
  const a = Math.atan2(y - 0.05, x + 0.05);
  const facet = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 5);
  const shade = [0.55, 0.4, 0.62, 0.95, 0.8][facet % 5];
  return [cov, smooth(-0.08, -0.01, d) * 0.5, shade];
};

// Six arcane runes built from strokes (futhark-like shapes plus a few sigils).
const RUNES = [
  // ᚠ-like
  (x, y) => Math.min(sdSegment(x, y, -0.25, -0.75, -0.25, 0.75), sdSegment(x, y, -0.25, 0.75, 0.4, 0.4), sdSegment(x, y, -0.25, 0.2, 0.35, -0.12)),
  // diamond with a spine
  (x, y) =>
    Math.min(
      sdPolyline(x, y, [
        [0, 0.72],
        [0.42, 0],
        [0, -0.72],
        [-0.42, 0],
        [0, 0.72],
      ]),
      sdSegment(x, y, 0, -0.85, 0, 0.85),
    ),
  // ᛏ arrow
  (x, y) => Math.min(sdSegment(x, y, 0, -0.78, 0, 0.7), sdSegment(x, y, 0, 0.7, -0.42, 0.25), sdSegment(x, y, 0, 0.7, 0.42, 0.25)),
  // ringed eye
  (x, y) => Math.min(Math.abs(len(x, y) - 0.55), len(x, y) - 0.12 < 0 ? 0 : len(x, y) - 0.12, sdSegment(x, y, -0.8, 0, -0.55, 0), sdSegment(x, y, 0.55, 0, 0.8, 0)),
  // ᛗ-like
  (x, y) =>
    Math.min(
      sdSegment(x, y, -0.4, -0.75, -0.4, 0.7),
      sdSegment(x, y, 0.4, -0.75, 0.4, 0.7),
      sdSegment(x, y, -0.4, 0.7, 0.4, 0.05),
      sdSegment(x, y, 0.4, 0.7, -0.4, 0.05),
    ),
  // crescent and star dot
  (x, y) => Math.min(sdArc(x, y, -0.1, 0, 0.6, Math.PI * 0.35, Math.PI * 1.65), len(x - 0.38, y) - 0.1 < 0 ? 0 : len(x - 0.38, y) - 0.1),
];
RUNES.forEach((fn, i) => {
  cells[SPRITE.rune + i] = (x, y) => {
    const d = fn(x * 1.1, y * 1.1) / 1.1;
    const cov = Math.max(stroke(d, 0.085), Math.exp(-(d * d) * 60) * 0.35 * (1 - smooth(0.85, 0.97, Math.max(Math.abs(x), Math.abs(y)))));
    return [cov, clamp(1 - d / 0.085), 0];
  };
});

cells[SPRITE.lightning] = (x, y) => {
  const main = [
    [-0.15, 0.92],
    [0.12, 0.35],
    [-0.12, 0.18],
    [0.18, -0.35],
    [-0.02, -0.42],
    [0.1, -0.92],
  ];
  const branch = [
    [0.12, 0.35],
    [0.45, 0.2],
    [0.38, -0.05],
  ];
  const d = Math.min(sdPolyline(x, y, main), sdPolyline(x, y, branch) + 0.015);
  const cov = Math.max(stroke(d, 0.06), Math.exp(-d * d * 40) * 0.45 * (1 - smooth(0.85, 0.98, len(x, y))));
  return [cov, clamp(1 - d / 0.06), 0];
};

cells[SPRITE.healCross] = (x, y) => {
  const box = (w, h) => Math.max(Math.abs(x) - w, Math.abs(y) - h);
  const d = Math.min(box(0.2, 0.62), box(0.62, 0.2)) - 0.1;
  const cov = Math.max(1 - smooth(-0.012, 0.012, d), Math.exp(-(len(x, y) ** 2) * 3) * 0.3 * (1 - smooth(0.85, 0.98, len(x, y))));
  return [cov, clamp(-d / 0.25), 0];
};

// ---------------------------------------------------------------- atlas rendering
function renderAtlas() {
  const { columns, rows, cell } = ATLAS;
  const width = columns * cell;
  const height = rows * cell;
  const px = new Uint8Array(width * height * 3);
  const ss = 3; // supersampling per axis
  for (let index = 0; index < columns * rows; index += 1) {
    const fn = cells[index];
    if (!fn) throw new Error(`atlas cell ${index} has no generator`);
    const ox = (index % columns) * cell;
    const oy = Math.floor(index / columns) * cell;
    for (let j = 0; j < cell; j += 1) {
      for (let i = 0; i < cell; i += 1) {
        let c = 0;
        let h = 0;
        let s = 0;
        for (let sy = 0; sy < ss; sy += 1) {
          for (let sx = 0; sx < ss; sx += 1) {
            const u = ((i + (sx + 0.5) / ss) / cell) * 2 - 1;
            const v = 1 - ((j + (sy + 0.5) / ss) / cell) * 2;
            // Keep a 3 % margin free so mipmaps never bleed into the neighbour cell.
            const [cc, hh, sh] = fn(u * 1.03, v * 1.03);
            c += cc;
            h += hh * cc;
            s += sh * cc;
          }
        }
        const n = ss * ss;
        const cov = c / n;
        const heat = cov > 0 ? h / c : 0;
        const shade = cov > 0 ? s / c : 0;
        const o = ((oy + j) * width + ox + i) * 3;
        px[o] = Math.round(clamp(cov) * 255);
        px[o + 1] = Math.round(clamp(heat) * 255);
        px[o + 2] = Math.round(clamp(shade) * 255);
      }
    }
  }
  return { width, height, px };
}

function downsample({ width, height, px }) {
  const w = width / 2;
  const h = height / 2;
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      for (let c = 0; c < 3; c += 1) {
        const a = px[((y * 2) * width + x * 2) * 3 + c];
        const b = px[((y * 2) * width + x * 2 + 1) * 3 + c];
        const d = px[((y * 2 + 1) * width + x * 2) * 3 + c];
        const e = px[((y * 2 + 1) * width + x * 2 + 1) * 3 + c];
        out[(y * w + x) * 3 + c] = Math.round((a + b + d + e) / 4);
      }
    }
  }
  return { width: w, height: h, px: out };
}

// ---------------------------------------------------------------- noise
function renderNoise() {
  const size = 256;
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * 8;
      const v = (y / size) * 8;
      const a = fbm(u, v, 8, 101, 5);
      const w = clamp(worley((x / size) * 10, (y / size) * 10, 10, 202) / 0.9);
      const b = fbm(u + 3.7, v + 9.1, 8, 303, 5);
      const ridged = 1 - Math.abs(fbm(u * 0.5, v * 0.5, 4, 404, 5) * 2 - 1);
      const o = (y * size + x) * 4;
      px[o] = Math.round(clamp((a - 0.5) * 1.6 + 0.5) * 255);
      px[o + 1] = Math.round(w * 255);
      px[o + 2] = Math.round(clamp((b - 0.5) * 1.6 + 0.5) * 255);
      px[o + 3] = Math.round(clamp(ridged * ridged) * 255);
    }
  }
  return { width: size, height: size, px };
}

// ---------------------------------------------------------------- ramps
const RAMPS = {
  fire: [
    [0, '#9E1050'],
    [0.22, '#E8321E'],
    [0.45, '#FF7A12'],
    [0.66, '#FFB627'],
    [0.84, '#FFE79A'],
    [1, '#FFFFFF'],
  ],
  frost: [
    [0, '#1B4FA8'],
    [0.3, '#3D8BFF'],
    [0.55, '#57D4FF'],
    [0.78, '#BFF3FF'],
    [1, '#FFFFFF'],
  ],
  lightning: [
    [0, '#0E6E99'],
    [0.32, '#2EE6D6'],
    [0.62, '#A6FFF7'],
    [1, '#FFFFFF'],
  ],
  arcane: [
    [0, '#4A2F8F'],
    [0.3, '#A64DFF'],
    [0.6, '#E07BFF'],
    [0.82, '#F3E0FF'],
    [1, '#FFFFFF'],
  ],
  holy: [
    [0, '#B07A22'],
    [0.3, '#F2C14E'],
    [0.6, '#FFD75E'],
    [0.8, '#FFEDB0'],
    [1, '#FFFFFF'],
  ],
  shadow: [
    [0, '#140B2E'],
    [0.32, '#4E0F47'],
    [0.58, '#8A1E7A'],
    [0.8, '#E83FCB'],
    [1, '#FFC2F1'],
  ],
  nature: [
    [0, '#1E5B3A'],
    [0.35, '#3FA86B'],
    [0.6, '#6CF79A'],
    [0.82, '#C8FFB0'],
    [1, '#FFFFFF'],
  ],
  physical: [
    [0, '#5A6192'],
    [0.35, '#AEB6D6'],
    [0.62, '#F2C14E'],
    [0.85, '#FFE9A8'],
    [1, '#FFFFFF'],
  ],
  heal: [
    [0, '#1E7A4A'],
    [0.38, '#3FD27A'],
    [0.62, '#6CF79A'],
    [0.84, '#E9FFD9'],
    [1, '#FFFFFF'],
  ],
  shieldGold: [
    [0, '#9C6A24'],
    [0.38, '#F2C14E'],
    [0.72, '#FFE9A8'],
    [1, '#FFFFFF'],
  ],
  ice: [
    [0, '#0B3A6B'],
    [0.25, '#1F6FB8'],
    [0.5, '#57D4FF'],
    [0.75, '#CFF6FF'],
    [1, '#FFFFFF'],
  ],
  poison: [
    [0, '#2A0F3A'],
    [0.35, '#5E2A8A'],
    [0.62, '#8AE05A'],
    [1, '#E9FFD9'],
  ],
  runeMagenta: [
    [0, '#7A1670'],
    [0.38, '#E83FCB'],
    [0.72, '#FF9BE6'],
    [1, '#FFFFFF'],
  ],
  teal: [
    [0, '#0B4F5A'],
    [0.38, '#0E8C99'],
    [0.68, '#2EE6D6'],
    [1, '#E6FFFC'],
  ],
  smoke: [
    [0, '#2B2148'],
    [0.38, '#51477A'],
    [0.7, '#857CB0'],
    [1, '#C9C3E6'],
  ],
};

const hexRgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function renderRamps() {
  const width = 256;
  const px = new Uint8Array(width * RAMP_ROWS * 3);
  for (const [name, row] of Object.entries(RAMP)) {
    for (let x = 0; x < width; x += 1) {
      const t = x / (width - 1);
      let rgb;
      if (name === 'linear') {
        const g = Math.round(t * 255);
        rgb = [g, g, g];
      } else {
        // Hard toon steps: each stop owns the interval up to the next stop, with a 2 px blend.
        const stops = RAMPS[name];
        let k = 0;
        while (k < stops.length - 1 && t >= stops[k + 1][0]) k += 1;
        const cur = hexRgb(stops[k][1]);
        const next = k < stops.length - 1 ? stops[k + 1] : null;
        let blend = 0;
        if (next) blend = smooth(next[0] - 2 / width, next[0], t);
        const nrgb = next ? hexRgb(next[1]) : cur;
        rgb = cur.map((c, i) => Math.round(mix(c, nrgb[i], blend)));
      }
      const o = (row * width + x) * 3;
      px[o] = rgb[0];
      px[o + 1] = rgb[1];
      px[o + 2] = rgb[2];
    }
  }
  return { width, height: RAMP_ROWS, px };
}

// ---------------------------------------------------------------- write
const write = (name, img, channels) => {
  const file = join(OUT, name);
  writeFileSync(file, encodePng(img.width, img.height, img.px, channels));
  console.log(`wrote ${name} ${img.width}×${img.height}`);
};

const atlas = renderAtlas();
write('sprites.png', atlas, 3);
write('sprites-low.png', downsample(atlas), 3);
write('noise.png', renderNoise(), 4);
write('ramps.png', renderRamps(), 3);
