/**
 * Critically damped springs for every eased motion on the board (re-flow, hand fan, drag
 * follow, lifts). Exact closed-form step: stable for any dt, never overshoots, and the same
 * target always gives the same path — no per-frame randomness (PARITY B10: nothing jitters).
 */
import type { Vector3 } from 'three';

export interface Spring {
  x: number;
  v: number;
}

export function spring(x = 0): Spring {
  return { x, v: 0 };
}

/** Advances `s` toward `target`. `omega` ≈ 4 / settle-time (rad/s). */
export function stepSpring(s: Spring, target: number, omega: number, dt: number): number {
  if (dt <= 0) return s.x;
  const x0 = s.x - target;
  const decay = Math.exp(-omega * dt);
  const tmp = (s.v + omega * x0) * dt;
  s.v = (s.v - omega * tmp) * decay;
  s.x = target + (x0 + tmp) * decay;
  if (Math.abs(s.x - target) < 1e-5 && Math.abs(s.v) < 1e-4) {
    s.x = target;
    s.v = 0;
  }
  return s.x;
}

/** Vector spring: position `p` with velocity `v`, both mutated. */
export function stepSpring3(p: Vector3, v: Vector3, target: Vector3, omega: number, dt: number): void {
  if (dt <= 0) return;
  const decay = Math.exp(-omega * dt);
  const ox = p.x - target.x;
  const oy = p.y - target.y;
  const oz = p.z - target.z;
  const tx = (v.x + omega * ox) * dt;
  const ty = (v.y + omega * oy) * dt;
  const tz = (v.z + omega * oz) * dt;
  v.set((v.x - omega * tx) * decay, (v.y - omega * ty) * decay, (v.z - omega * tz) * decay);
  p.set(target.x + (ox + tx) * decay, target.y + (oy + ty) * decay, target.z + (oz + tz) * decay);
}

/** Frame-rate independent exponential approach (for colours/opacity where velocity is irrelevant). */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Ease-out with a small overshoot (pops, slams). */
export function easeOutBack(t: number, s = 1.70158): number {
  const u = clamp01(t) - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

export function easeInOutCubic(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}
