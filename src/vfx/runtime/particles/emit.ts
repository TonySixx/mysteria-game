import { log } from '../../../core/log';
import type { Rng } from '../../../core/rng';
import type { ElementTheme } from '../../themes';
import { resolveThemeColor } from '../../themes';
import type { EmitterDirection, EmitterShape, ParticlePreset, ParticleTuning, RampRef } from '../../types';
import { linearColor } from '../core/colors';
import type { XYZ } from '../core/math';
import { RAMP, SPRITE } from '../textures/atlasLayout';
import { createParticleSpawn, type ParticleSystem } from './ParticleSystem';
import { PARTICLE_PRESETS } from './presets';

/** Per-effect context the emitters read (theme, randomness, playback scaling). */
export interface EmitContext {
  rng: Rng;
  theme: ElementTheme;
  sideColor: string;
  /** Director playback rate: particles live shorter and move faster at higher rates. */
  rate: number;
  /** Tier × reduced-motion count multiplier. */
  countScale: number;
}

export interface EmitRequest extends ParticleTuning {
  preset: ParticlePreset;
  count: number;
  shape?: EmitterShape;
  radius?: number;
  direction?: EmitterDirection;
  /** Flight direction (normalised) for `forward` / `backward`. */
  forward?: XYZ | null;
  /** Spread the particles' births over this many seconds (game time at 1×). */
  emitFor?: number;
  /** Seconds to wait before the first particle (game time at 1×). */
  delay?: number;
  /** Set by the runtime: this is an impact burst (theme may flip radial → inward). */
  impact?: boolean;
}

const spawn = createParticleSpawn();
const dir = { x: 0, y: 0, z: 0 };
const pos = { x: 0, y: 0, z: 0 };

function rampIndex(ref: RampRef | undefined, theme: ElementTheme): number {
  if (!ref) return -1;
  return RAMP[ref === 'element' ? theme.ramp : ref];
}

function randomUnit(rng: Rng, out: XYZ): XYZ {
  const z = rng.range(-1, 1);
  const a = rng.range(0, Math.PI * 2);
  const r = Math.sqrt(1 - z * z);
  out.x = r * Math.cos(a);
  out.y = z;
  out.z = r * Math.sin(a);
  return out;
}

/** Random direction inside a cone of half-angle `deg` around `axis` (normalised). */
function cone(rng: Rng, ax: number, ay: number, az: number, deg: number, out: XYZ): XYZ {
  const half = (Math.min(Math.max(deg, 0), 180) * Math.PI) / 180;
  const cosMax = Math.cos(half);
  const cz = rng.range(cosMax, 1);
  const sz = Math.sqrt(Math.max(0, 1 - cz * cz));
  const phi = rng.range(0, Math.PI * 2);
  // Basis around the axis.
  let ux: number;
  let uy: number;
  let uz: number;
  if (Math.abs(ay) < 0.9) {
    ux = -az;
    uy = 0;
    uz = ax;
  } else {
    ux = 0;
    uy = az;
    uz = -ay;
  }
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = ay * uz - az * uy;
  const vy = az * ux - ax * uz;
  const vz = ax * uy - ay * ux;
  const c = Math.cos(phi) * sz;
  const s = Math.sin(phi) * sz;
  out.x = ax * cz + ux * c + vx * s;
  out.y = ay * cz + uy * c + vy * s;
  out.z = az * cz + uz * c + vz * s;
  return out;
}

function samplePosition(rng: Rng, shape: EmitterShape, radius: number, out: XYZ): XYZ {
  switch (shape) {
    case 'point':
      out.x = 0;
      out.y = 0;
      out.z = 0;
      break;
    case 'sphere': {
      randomUnit(rng, out);
      const r = radius * Math.cbrt(rng.next());
      out.x *= r;
      out.y *= r;
      out.z *= r;
      break;
    }
    case 'hemisphere': {
      randomUnit(rng, out);
      out.y = Math.abs(out.y) * 0.6;
      out.x *= radius;
      out.y *= radius;
      out.z *= radius;
      break;
    }
    case 'disc': {
      const a = rng.range(0, Math.PI * 2);
      const r = radius * Math.sqrt(rng.next());
      out.x = Math.cos(a) * r;
      out.y = 0;
      out.z = Math.sin(a) * r;
      break;
    }
    case 'ring': {
      const a = rng.range(0, Math.PI * 2);
      out.x = Math.cos(a) * radius;
      out.y = 0;
      out.z = Math.sin(a) * radius;
      break;
    }
    case 'column': {
      const a = rng.range(0, Math.PI * 2);
      const r = radius * 0.35 * Math.sqrt(rng.next());
      out.x = Math.cos(a) * r;
      out.y = rng.range(0, radius * 2);
      out.z = Math.sin(a) * r;
      break;
    }
    case 'token': {
      const a = rng.range(0, Math.PI * 2);
      out.x = Math.cos(a) * 0.8;
      out.y = rng.range(-0.1, 0.05);
      out.z = Math.sin(a) * 0.8;
      break;
    }
  }
  return out;
}

/** Most particles one burst may spawn (safety limit; validation also flags counts above it). */
export const MAX_BURST = 600;

/**
 * Emits `count × countScale` particles of a preset at `origin`. Allocation-free: one shared
 * spawn record is filled and copied into the particle ring buffer per particle.
 */
export function emitParticles(system: ParticleSystem, req: EmitRequest, origin: XYZ, ctx: EmitContext): number {
  const preset = PARTICLE_PRESETS[req.preset];
  const { rng, theme, rate } = ctx;
  const wanted = Math.max(1, Math.round((Number.isFinite(req.count) ? req.count : 1) * ctx.countScale));
  const n = Math.min(wanted, MAX_BURST, system.frameRoom);
  if (wanted > MAX_BURST) log.warnOnce('vfx', `burst:${req.preset}`, `burst of ${wanted} ${req.preset} clamped to ${MAX_BURST}`);
  const shape = req.shape ?? preset.shape;
  const radius = req.radius ?? preset.radius;
  let direction = req.direction ?? preset.direction;
  if (req.impact && req.direction === undefined && direction === 'radial') direction = theme.motion.impactDirection;
  const speed = req.speed ?? preset.speed;
  const life = req.life ?? preset.life;
  const size = req.size ?? preset.size;
  const sizeEnd = (req.sizeEnd ?? preset.sizeEnd / preset.size) * size;
  const gravity = req.gravity ?? preset.gravity + theme.motion.gravity * (preset.blend === 'add' ? 1 : 0.4);
  const drag = req.drag ?? preset.drag;
  const turbulence = (req.turbulence ?? preset.turbulence) * (req.turbulence === undefined ? theme.motion.turbulence : 1);
  const orbit = req.orbit ?? (direction === 'inward' || preset.blend === 'add' ? theme.motion.orbit : 0);
  const attract = req.attract ?? (direction === 'inward' ? 0.85 : 0);
  const spread = req.spread ?? preset.spread;
  const blend = req.blend ?? preset.blend;
  const intensity = Math.min(4, req.intensity ?? preset.intensity);
  const c0 = linearColor(resolveThemeColor(req.color ?? preset.color, theme, 'core', ctx.sideColor));
  const c1 = linearColor(resolveThemeColor(req.colorEnd ?? preset.colorEnd, theme, 'core', ctx.sideColor));
  const hot = req.hot ?? preset.hot;
  const ramp = rampIndex(preset.ramp, theme);
  const cell = SPRITE[preset.sprite];
  const jitter = preset.sizeJitter ?? 0.4;
  const emitFor = (req.emitFor ?? 0) / rate;
  const delay = (req.delay ?? 0) / rate;
  const fwd = req.forward;

  spawn.fade = preset.fade;
  spawn.hot = hot;
  spawn.gravity = gravity * rate * rate;
  spawn.drag = drag * rate;
  spawn.turbulence = turbulence;
  spawn.orbit = orbit * rate;
  spawn.attract = attract;
  spawn.ax = origin.x;
  spawn.ay = origin.y;
  spawn.az = origin.z;
  spawn.flipbook = preset.flipbook ?? 0;
  spawn.rampRow = ramp;
  spawn.stretch = (preset.stretch ?? 0) / rate;
  spawn.orient = preset.orient === 'velocity' ? 1 : preset.orient === 'ground' ? 2 : 0;
  spawn.additive = blend === 'add' ? 1 : 0;
  spawn.r0 = c0.r * intensity;
  spawn.g0 = c0.g * intensity;
  spawn.b0 = c0.b * intensity;
  spawn.r1 = c1.r * intensity;
  spawn.g1 = c1.g * intensity;
  spawn.b1 = c1.b * intensity;

  for (let i = 0; i < n; i += 1) {
    samplePosition(rng, shape, radius, pos);
    switch (direction) {
      case 'radial': {
        dir.x = pos.x;
        dir.y = pos.y;
        dir.z = pos.z;
        let l = Math.hypot(dir.x, dir.y, dir.z);
        if (l < 1e-4) {
          randomUnit(rng, dir);
          l = 1;
        }
        dir.x /= l;
        dir.y /= l;
        dir.z /= l;
        // Splash up and out, never down into the table; widen by the spread.
        cone(rng, dir.x, Math.abs(dir.y) * 0.8 + 0.25, dir.z, Math.min(spread, 25), dir);
        const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
        dir.x /= dl;
        dir.y /= dl;
        dir.z /= dl;
        break;
      }
      case 'up':
        cone(rng, 0, 1, 0, spread, dir);
        break;
      case 'inward': {
        let l = Math.hypot(pos.x, pos.y, pos.z);
        if (l < 1e-4) {
          randomUnit(rng, pos);
          pos.x *= radius;
          pos.y = Math.abs(pos.y) * radius;
          pos.z *= radius;
          l = radius;
        }
        dir.x = -pos.x / l;
        dir.y = -pos.y / l;
        dir.z = -pos.z / l;
        break;
      }
      case 'forward':
      case 'backward': {
        const s = direction === 'forward' ? 1 : -1;
        if (fwd) cone(rng, fwd.x * s, fwd.y * s, fwd.z * s, spread, dir);
        else cone(rng, 0, 1, 0, spread, dir);
        break;
      }
      case 'random':
        randomUnit(rng, dir);
        break;
    }
    const sp = speed * (0.55 + 0.45 * rng.next()) * rate;
    spawn.x = origin.x + pos.x;
    spawn.y = origin.y + pos.y;
    spawn.z = origin.z + pos.z;
    spawn.vx = dir.x * sp;
    spawn.vy = dir.y * sp;
    spawn.vz = dir.z * sp;
    spawn.life = (life * (0.7 + 0.3 * rng.next())) / rate;
    const sj = 1 + (rng.next() * 2 - 1) * jitter;
    spawn.size0 = size * sj;
    spawn.size1 = sizeEnd * sj;
    spawn.rotation = rng.range(0, Math.PI * 2);
    spawn.spin = (rng.next() * 2 - 1) * preset.spin * rate;
    spawn.turbulenceFreq = (3 + rng.next() * 4) * rate;
    spawn.cell = preset.variants ? cell + Math.floor(rng.next() * preset.variants) : cell;
    spawn.seed = rng.next();
    system.spawn(spawn, delay + (emitFor > 0 ? (i / n) * emitFor : 0));
  }
  return n;
}

/** Emits a single particle with explicit motion (trails, sparks along a path). */
export function emitOne(
  system: ParticleSystem,
  preset: ParticlePreset,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  ctx: EmitContext,
  overrides?: { size?: number; life?: number; color?: ParticleTuning['color']; colorEnd?: ParticleTuning['colorEnd']; gravity?: number; drag?: number },
): void {
  const p = PARTICLE_PRESETS[preset];
  const { rng, theme, rate } = ctx;
  const c0 = linearColor(resolveThemeColor(overrides?.color ?? p.color, theme, 'core', ctx.sideColor));
  const c1 = linearColor(resolveThemeColor(overrides?.colorEnd ?? p.colorEnd, theme, 'core', ctx.sideColor));
  const intensity = p.intensity;
  const size = (overrides?.size ?? p.size) * (1 + (rng.next() * 2 - 1) * (p.sizeJitter ?? 0.4));
  spawn.x = x;
  spawn.y = y;
  spawn.z = z;
  spawn.vx = vx * rate;
  spawn.vy = vy * rate;
  spawn.vz = vz * rate;
  spawn.life = ((overrides?.life ?? p.life) * (0.7 + 0.3 * rng.next())) / rate;
  spawn.r0 = c0.r * intensity;
  spawn.g0 = c0.g * intensity;
  spawn.b0 = c0.b * intensity;
  spawn.r1 = c1.r * intensity;
  spawn.g1 = c1.g * intensity;
  spawn.b1 = c1.b * intensity;
  spawn.fade = p.fade;
  spawn.hot = p.hot;
  spawn.size0 = size;
  spawn.size1 = size * (p.sizeEnd / p.size);
  spawn.rotation = rng.range(0, Math.PI * 2);
  spawn.spin = (rng.next() * 2 - 1) * p.spin * rate;
  spawn.gravity = (overrides?.gravity ?? p.gravity) * rate * rate;
  spawn.drag = (overrides?.drag ?? p.drag) * rate;
  spawn.turbulence = p.turbulence * theme.motion.turbulence;
  spawn.turbulenceFreq = (3 + rng.next() * 4) * rate;
  spawn.ax = x;
  spawn.ay = y;
  spawn.az = z;
  spawn.attract = 0;
  spawn.orbit = 0;
  spawn.cell = p.variants ? SPRITE[p.sprite] + Math.floor(rng.next() * p.variants) : SPRITE[p.sprite];
  spawn.flipbook = p.flipbook ?? 0;
  spawn.rampRow = rampIndex(p.ramp, theme);
  spawn.stretch = (p.stretch ?? 0) / rate;
  spawn.orient = p.orient === 'velocity' ? 1 : p.orient === 'ground' ? 2 : 0;
  spawn.additive = p.blend === 'add' ? 1 : 0;
  spawn.seed = rng.next();
  system.spawn(spawn);
}
