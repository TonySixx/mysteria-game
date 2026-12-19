/**
 * Small allocation-free math helpers shared by the VFX systems (pure, unit-tested).
 * Vectors are plain `{ x, y, z }` objects so these run in Node tests without three.js;
 * three's `Vector3` satisfies the same shape.
 */
export interface XYZ {
  x: number;
  y: number;
  z: number;
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

export type Ease = 'linear' | 'accelerate' | 'decelerate';

/** Path progress for a projectile: `accelerate` launches slow and hits fast (impact feel). */
export function ease(kind: Ease, t: number): number {
  const k = clamp01(t);
  if (kind === 'accelerate') return k * k * (0.35 + 0.65 * k) + k * 0.0; // ≈ ease-in, still moving at t=0
  if (kind === 'decelerate') return 1 - (1 - k) * (1 - k);
  return k;
}

/** Cubic Bézier point into `out`. */
export function bezier3(out: XYZ, p0: XYZ, p1: XYZ, p2: XYZ, p3: XYZ, t: number): XYZ {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  out.x = a * p0.x + b * p1.x + c * p2.x + d * p3.x;
  out.y = a * p0.y + b * p1.y + c * p2.y + d * p3.y;
  out.z = a * p0.z + b * p1.z + c * p2.z + d * p3.z;
  return out;
}

/** Cubic Bézier tangent (not normalised) into `out`. */
export function bezier3Tangent(out: XYZ, p0: XYZ, p1: XYZ, p2: XYZ, p3: XYZ, t: number): XYZ {
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  out.x = a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x);
  out.y = a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y);
  out.z = a * (p1.z - p0.z) + b * (p2.z - p1.z) + c * (p3.z - p2.z);
  return out;
}

/**
 * Control points of an arcing flight from `from` to `to`: lifts by `arc`, bends sideways by
 * `curve` (signed, perpendicular to the flight on the table plane). Writes `c1`, `c2`.
 */
export function arcControls(from: XYZ, to: XYZ, arc: number, curve: number, c1: XYZ, c2: XYZ): void {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz) || 1;
  // Perpendicular on the table plane.
  const px = -dz / len;
  const pz = dx / len;
  c1.x = from.x + dx * 0.25 + px * curve;
  c1.y = from.y + arc * 1.25;
  c1.z = from.z + dz * 0.25 + pz * curve;
  c2.x = from.x + dx * 0.78 - px * curve * 0.35;
  c2.y = to.y + arc * 0.85;
  c2.z = from.z + dz * 0.78 - pz * curve * 0.35;
}

/** Normalises in place; returns the original length. */
export function normalize(v: XYZ): number {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l > 1e-8) {
    v.x /= l;
    v.y /= l;
    v.z /= l;
  }
  return l;
}

/** Writes any unit vector perpendicular to `n` into `out`. */
export function perpendicular(out: XYZ, n: XYZ): XYZ {
  if (Math.abs(n.y) < 0.9) {
    // n × up
    out.x = -n.z;
    out.y = 0;
    out.z = n.x;
  } else {
    // n × right
    out.x = 0;
    out.y = n.z;
    out.z = -n.y;
  }
  normalize(out);
  return out;
}

/** Overshooting "pop" curve used for numbers and flashes: 0 → 1 with a bounce above 1. */
export function popScale(t: number, overshoot = 1.35, settle = 0.35): number {
  if (t <= 0) return 0;
  if (t < settle * 0.45) {
    const k = t / (settle * 0.45);
    return overshoot * (1 - (1 - k) * (1 - k));
  }
  if (t < settle) {
    const k = (t - settle * 0.45) / (settle * 0.55);
    return lerp(overshoot, 1, smoothstep(0, 1, k));
  }
  return 1;
}
