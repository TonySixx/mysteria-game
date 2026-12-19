import { Color, Vector3 } from 'three';
import type { EntityRef } from '../../../domain/entities';
import { ELEMENT_THEMES, resolveThemeColor, type ElementTheme } from '../../themes';
import type { EffectLayer, ParticlePreset } from '../../types';
import { linearColor } from '../core/colors';
import { arcControls, bezier3, bezier3Tangent, ease as easeFn, type Ease, normalize, perpendicular } from '../core/math';
import { SeededRng } from '../core/random';
import { emitOne, type EmitContext } from '../particles/emit';
import type { ParticleSystem } from '../particles/ParticleSystem';
import type { QuadItem, QuadPool } from '../systems/QuadPool';
import type { StripItem, StripPool } from '../systems/StripPool';
import { RAMP, SPRITE } from '../textures/atlasLayout';

type ProjectileLayer = Extract<EffectLayer, { kind: 'projectile' }>;

const TRAIL_POINTS = 26;

/** What the runtime needs back when a projectile lands (nested impact effect). */
export interface ProjectileLanding {
  impact: string | undefined;
  element: ElementTheme;
  elementName: string;
  rate: number;
  source: EntityRef | null;
  target: EntityRef | null;
  point: Vector3;
  direction: Vector3;
  /** Nesting depth of the effect that launched it (its impact plays one deeper). */
  depth: number;
}

interface Projectile {
  active: boolean;
  age: number;
  travel: number;
  ease: Ease;
  from: Vector3;
  to: Vector3;
  c1: Vector3;
  c2: Vector3;
  spiralR: number;
  spiralTurns: number;
  model: ProjectileLayer['model'];
  trail: ProjectileLayer['trail'];
  scale: number;
  head: QuadItem | null;
  halo: QuadItem | null;
  strip: StripItem | null;
  ctx: EmitContext;
  rng: SeededRng;
  emitAcc: number;
  arrived: boolean;
  afterAge: number;
  /** Trail length in path parameter units. */
  trailLag: number;
  trailWidth: number;
  sparkPreset: ParticlePreset;
  sparkRate: number;
  landing: ProjectileLanding;
  spin: number;
}

/**
 * Projectiles on curved flights (cubic Bézier with arc height, sideways bend and optional
 * corkscrew), with a themed head (orb shader or atlas sprite), a ribbon trail sampled along the
 * path itself (smooth at any frame rate, no history buffer) and particles shed on the way.
 */
export class Projectiles {
  private readonly recs: Projectile[] = [];
  private readonly p = new Vector3();
  private readonly q = new Vector3();
  private readonly tan = new Vector3();
  private readonly nrm = new Vector3();
  private readonly bin = new Vector3();
  private readonly color = new Color();
  /** Reused override for shed particles (no per-frame literals). */
  private readonly shed = { life: 0.45, size: 0.15 };

  private shedTuning(rec: Projectile): { life: number; size: number } {
    this.shed.size = (rec.sparkPreset === 'smoke' ? 0.38 : 0.15) * rec.scale;
    return this.shed;
  }

  constructor(
    private readonly quads: QuadPool,
    private readonly strips: StripPool,
    private readonly particles: ParticleSystem,
    capacity: number,
    private readonly onLand: (landing: ProjectileLanding) => void,
  ) {
    for (let i = 0; i < capacity; i += 1) {
      const rng = new SeededRng();
      this.recs.push({
        active: false,
        age: 0,
        travel: 1,
        ease: 'accelerate',
        from: new Vector3(),
        to: new Vector3(),
        c1: new Vector3(),
        c2: new Vector3(),
        spiralR: 0,
        spiralTurns: 0,
        model: 'orb',
        trail: 'ribbon',
        scale: 1,
        head: null,
        halo: null,
        strip: null,
        ctx: { rng, theme: ELEMENT_THEMES.arcane, sideColor: '#2EE6D6', rate: 1, countScale: 1 },
        rng,
        emitAcc: 0,
        arrived: false,
        afterAge: 0,
        trailLag: 0.3,
        trailWidth: 0.34,
        sparkPreset: 'sparks',
        sparkRate: 40,
        landing: { impact: undefined, element: ELEMENT_THEMES.arcane, elementName: 'arcane', rate: 1, source: null, target: null, point: new Vector3(), direction: new Vector3(), depth: 0 },
        spin: 0,
      });
    }
  }

  /** Launches one projectile. Returns false when the pool is exhausted (layer skipped). */
  launch(
    layer: ProjectileLayer,
    from: Vector3,
    to: Vector3,
    ctx: EmitContext,
    elementName: string,
    seed: number,
    refs: { source: EntityRef | null; target: EntityRef | null },
    depth = 0,
  ): boolean {
    const rec = this.freeRecord();
    const theme = ctx.theme;
    rec.active = true;
    rec.age = 0;
    rec.arrived = false;
    rec.afterAge = 0;
    rec.emitAcc = 0;
    rec.rng.seed(seed);
    rec.ctx.theme = theme;
    rec.ctx.sideColor = ctx.sideColor;
    rec.ctx.rate = ctx.rate;
    rec.ctx.countScale = ctx.countScale;
    rec.travel = Math.max(0.05, layer.travel);
    rec.model = layer.model;
    rec.trail = layer.trail;
    rec.scale = layer.scale ?? 1;
    rec.ease = layer.ease ?? (layer.model === 'orb' || layer.model === 'skull' ? 'accelerate' : 'linear');
    rec.spiralR = layer.spiral?.radius ?? 0;
    rec.spiralTurns = layer.spiral?.turns ?? 0;
    rec.spin = layer.model === 'leaf' ? 9 : 0;
    rec.from.copy(from);
    rec.to.copy(to);
    const bend = layer.curve ?? (rec.rng.next() * 2 - 1) * 0.9;
    arcControls(from, to, layer.arc, bend, rec.c1, rec.c2);
    const chord = from.distanceTo(to) || 1;
    const pathLen = chord * (1 + layer.arc * 0.35 / chord) + layer.arc * 0.6;
    rec.trailLag = Math.min(0.85, (4.5 * rec.scale) / Math.max(pathLen, 0.5));
    rec.trailWidth = layer.trailWidth ?? 0.5 * rec.scale;
    rec.sparkPreset = layer.trail === 'smoke' ? 'smoke' : layer.trail === 'runes' ? 'runes' : theme.particles;
    rec.sparkRate = layer.trail === 'sparks' ? 70 : 38;
    rec.landing.impact = layer.impact;
    rec.landing.element = theme;
    rec.landing.elementName = elementName;
    rec.landing.rate = ctx.rate;
    rec.landing.source = refs.source;
    rec.landing.target = refs.target;
    rec.landing.depth = depth;

    // Head.
    const intensity = 1.6;
    this.color.copy(linearColor(resolveThemeColor(layer.color, theme, 'white', ctx.sideColor))).multiplyScalar(intensity);
    const rampRow = RAMP[theme.ramp];
    const shadowy = theme === ELEMENT_THEMES.shadow;
    const head = this.headFor(layer.model);
    if (head) {
      const u = head.u;
      u.uColor.value.copy(this.color);
      u.uRampRow.value = rampRow;
      u.uSeed.value = rec.rng.next() * 10;
      u.uCenter.value.copy(from);
      const s = 0.46 * rec.scale;
      const big = 0.95 * rec.scale;
      switch (layer.model) {
        case 'orb':
          // Big quad, small body: the flame licks trail behind without hitting the quad edge.
          u.uSize.value.set(big, big);
          u.uParams.value.set(0.3, 1.1, 0, shadowy ? 0 : 1);
          break;
        case 'bolt':
          u.uSize.value.set(big, big);
          u.uParams.value.set(0.2, 1.5, 0, shadowy ? 0 : 1);
          break;
        case 'shard':
          u.uCell.value = SPRITE.iceShardA;
          u.uSize.value.set(s * 1.1, s * 0.55);
          u.uParams.value.set(0, 0, 1, 0);
          u.uRampRow.value = theme.ramp === 'frost' ? RAMP.ice : rampRow;
          break;
        case 'arrow':
          u.uCell.value = SPRITE.spark;
          u.uSize.value.set(s * 1.6, s * 0.45);
          u.uParams.value.set(0, 0, 0, 1);
          break;
        case 'skull':
          u.uCell.value = SPRITE.skull;
          u.uSize.value.set(s, s);
          u.uParams.value.set(0, 0, 0, 0);
          u.uRampRow.value = RAMP.shadow;
          break;
        case 'leaf':
          u.uCell.value = SPRITE.leaf;
          u.uSize.value.set(s * 0.8, s * 0.8);
          u.uParams.value.set(0, 0, 0, 0);
          u.uRampRow.value = RAMP.nature;
          break;
      }
      u.uCameraBias.value = 0.9;
    }
    rec.head = head;
    const halo = this.quads.acquire('glow', 'billboard', 49);
    if (halo) {
      halo.u.uColor.value.copy(this.color).multiplyScalar(shadowy ? 0.7 : 0.9);
      halo.u.uRampRow.value = shadowy ? RAMP.runeMagenta : rampRow;
      const hs = 1.15 * rec.scale;
      halo.u.uSize.value.set(hs, hs);
      halo.u.uParams.value.set(1, 0, 0, 1);
      halo.u.uP.value = 0.25;
      halo.u.uCenter.value.copy(from);
      halo.u.uCameraBias.value = 0.8;
    }
    rec.halo = halo;

    // Trail ribbon.
    let strip: StripItem | null = null;
    if (layer.trail !== undefined) {
      strip = this.strips.acquire(layer.trail === 'smoke' ? 'shadow' : 'ribbon');
      if (strip) {
        const trailRamp = layer.trailRamp ? (layer.trailRamp === 'element' ? theme.ramp : layer.trailRamp) : theme.trailRamp;
        strip.u.uRampRow.value = RAMP[trailRamp];
        strip.u.uColor.value.setRGB(1.35, 1.35, 1.35);
        strip.u.uWidth.value = rec.trailWidth;
        strip.u.uRunes.value = layer.trail === 'runes' || trailRamp === 'runeMagenta' ? 1 : 0;
        strip.u.uRuneSpacing.value = rec.trailWidth * 1.15;
        strip.u.uSeed.value = rec.rng.next() * 10;
        strip.u.uOpacity.value = 1;
      }
    }
    rec.strip = strip;
    return true;
  }

  /**
   * A record for a new flight. Pool full: reuse one whose trail is only catching up, else land
   * the flight closest to its target now (its impact plays a little early, never not at all).
   */
  private freeRecord(): Projectile {
    let after: Projectile | null = null;
    let closest: Projectile | null = null;
    let closestK = -1;
    for (let i = 0; i < this.recs.length; i += 1) {
      const r = this.recs[i];
      if (!r.active) return r;
      if (r.arrived) {
        if (!after || r.afterAge > after.afterAge) after = r;
      } else {
        const k = r.age / r.travel;
        if (k > closestK) {
          closestK = k;
          closest = r;
        }
      }
    }
    if (after) {
      this.finish(after);
      return after;
    }
    const r = closest as Projectile;
    this.pathPoint(r, 1, this.p);
    r.arrived = true;
    r.landing.point.copy(r.to);
    r.landing.direction.copy(this.tan);
    this.finish(r);
    this.forced += 1;
    // Reserved while its impact plays: that impact may launch flights of its own.
    r.active = true;
    this.onLand(r.landing);
    return r;
  }

  /** Flights landed early because the pool was full (diagnostics). */
  forced = 0;

  private headFor(model: ProjectileLayer['model']): QuadItem | null {
    if (model === 'orb') return this.quads.acquire('orb', 'billboard', 51);
    if (model === 'bolt') return this.quads.acquire('orb', 'billboard', 51);
    if (model === 'shard' || model === 'arrow') return this.quads.acquire('sprite', 'aligned', 51);
    return this.quads.acquire('sprite', 'billboard', 51);
  }

  /** Position on the flight at path parameter `u` (0…1) into `out`; tangent into `this.tan`. */
  private pathPoint(rec: Projectile, u: number, out: Vector3): Vector3 {
    bezier3(out, rec.from, rec.c1, rec.c2, rec.to, u);
    if (rec.spiralR > 0) {
      bezier3Tangent(this.tan, rec.from, rec.c1, rec.c2, rec.to, u);
      normalize(this.tan);
      perpendicular(this.nrm, this.tan);
      this.bin.crossVectors(this.tan, this.nrm);
      const ang = u * rec.spiralTurns * Math.PI * 2;
      const r = rec.spiralR * Math.sin(Math.PI * u);
      out.addScaledVector(this.nrm, Math.cos(ang) * r).addScaledVector(this.bin, Math.sin(ang) * r);
    }
    return out;
  }

  update(dt: number): void {
    for (const rec of this.recs) {
      if (!rec.active) continue;
      const step = dt * rec.ctx.rate;
      if (!rec.arrived) {
        rec.age += step;
        const k = Math.min(1, rec.age / rec.travel);
        const u = easeFn(rec.ease, k);
        this.pathPoint(rec, u, this.p);
        // Direction of flight from a point just behind.
        this.pathPoint(rec, Math.max(0, u - 0.02), this.q);
        this.tan.subVectors(this.p, this.q);
        if (this.tan.lengthSq() < 1e-8) this.tan.subVectors(rec.to, rec.from);
        normalize(this.tan);
        if (rec.head) {
          rec.head.u.uCenter.value.copy(this.p);
          rec.head.u.uDir.value.copy(this.tan);
          rec.head.u.uAge.value += step;
          if (rec.spin !== 0) rec.head.u.uRot.value += rec.spin * step;
          // Grow in over the first 15 % of the flight.
          rec.head.u.uOpacity.value = Math.min(1, k / 0.08);
        }
        if (rec.halo) {
          rec.halo.u.uCenter.value.copy(this.p);
          rec.halo.u.uAge.value += step;
        }
        this.writeTrail(rec, u, Math.max(0, u - rec.trailLag), 1, step);
        // Shed particles along the way.
        rec.emitAcc += step * rec.sparkRate * rec.ctx.countScale;
        while (rec.emitAcc >= 1) {
          rec.emitAcc -= 1;
          const r = rec.rng;
          const jitter = 0.12 * rec.scale;
          emitOne(
            this.particles,
            rec.sparkPreset,
            this.p.x + r.range(-jitter, jitter),
            this.p.y + r.range(-jitter, jitter),
            this.p.z + r.range(-jitter, jitter),
            -this.tan.x * 1.2 + r.range(-0.8, 0.8),
            -this.tan.y * 1.2 + r.range(-0.4, 1.0),
            -this.tan.z * 1.2 + r.range(-0.8, 0.8),
            rec.ctx,
            this.shedTuning(rec),
          );
        }
        if (k >= 1) {
          rec.arrived = true;
          rec.landing.point.copy(rec.to);
          rec.landing.direction.copy(this.tan);
          if (rec.head) {
            this.quads.release(rec.head);
            rec.head = null;
          }
          if (rec.halo) {
            this.quads.release(rec.halo);
            rec.halo = null;
          }
          this.onLand(rec.landing);
        }
      } else {
        // Tail catches up with the impact point, then the ribbon is gone.
        rec.afterAge += step;
        const k = Math.min(1, rec.afterAge / 0.2);
        const tail = 1 - rec.trailLag * (1 - k);
        this.writeTrail(rec, 1, Math.min(1, tail), 1 - k, step);
        if (k >= 1) this.finish(rec);
      }
    }
  }

  private writeTrail(rec: Projectile, headU: number, tailU: number, opacity: number, step: number): void {
    const strip = rec.strip;
    if (!strip) return;
    strip.u.uAge.value += step;
    strip.u.uOpacity.value = opacity;
    if (headU - tailU < 1e-4) {
      strip.commit(0);
      return;
    }
    for (let i = 0; i < TRAIL_POINTS; i += 1) {
      const t = i / (TRAIL_POINTS - 1);
      const u = headU + (tailU - headU) * t;
      this.pathPoint(rec, u, this.q);
      // Wide just behind the head, tapering to a point.
      const w = (1 - t) ** 0.55 * Math.min(1, t * 5 + 0.45);
      strip.point(i, this.q.x, this.q.y, this.q.z, w);
    }
    strip.commit(TRAIL_POINTS);
  }

  private finish(rec: Projectile): void {
    rec.active = false;
    if (rec.head) this.quads.release(rec.head);
    if (rec.halo) this.quads.release(rec.halo);
    if (rec.strip) this.strips.release(rec.strip);
    rec.head = null;
    rec.halo = null;
    rec.strip = null;
  }

  get active(): number {
    let n = 0;
    for (const rec of this.recs) if (rec.active) n += 1;
    return n;
  }

  clear(): void {
    for (const rec of this.recs) if (rec.active) this.finish(rec);
  }
}
