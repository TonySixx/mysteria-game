import { Vector3 } from 'three';
import type { EntityRef } from '../../../domain/entities';
import type { AnchorResolver } from '../core/anchors';
import { emitOne, type EmitContext } from '../particles/emit';
import type { ParticleSystem } from '../particles/ParticleSystem';
import type { StripItem, StripPool } from '../systems/StripPool';
import { ELEMENT_THEMES } from '../../themes';
import { SeededRng } from '../core/random';

const POINTS = 30;

interface Ribbon {
  strip: StripItem | null;
  age: number;
  duration: number;
  rate: number;
  center: Vector3;
  followKey: string | null;
  followKind: EntityRef['kind'];
  radius: number;
  height: number;
  turns: number;
  down: boolean;
  phase: number;
  ctx: EmitContext;
  rng: SeededRng;
  emitAcc: number;
}

/**
 * Energy ribbons that wrap a token in a helix (buffs, heals, summons): the head climbs from
 * the base to the top over the first 60 % of the time while the tail follows, motes trail the
 * head. `down` reverses it for debuffs.
 */
/** Reused override for the head motes (no per-frame literals). */
const MOTE_TUNING = { life: 0.6 } as const;

export class Ribbons {
  private readonly recs: Ribbon[] = [];
  private readonly c = new Vector3();

  constructor(
    private readonly strips: StripPool,
    private readonly particles: ParticleSystem,
    private readonly anchors: AnchorResolver,
    capacity: number,
  ) {
    for (let i = 0; i < capacity; i += 1) {
      const rng = new SeededRng();
      this.recs.push({
        strip: null,
        age: 0,
        duration: 1,
        rate: 1,
        center: new Vector3(),
        followKey: null,
        followKind: 'unit',
        radius: 0.95,
        height: 1.3,
        turns: 1.6,
        down: false,
        phase: 0,
        ctx: { rng, theme: ELEMENT_THEMES.holy, sideColor: '#2EE6D6', rate: 1, countScale: 1 },
        rng,
        emitAcc: 0,
      });
    }
  }

  start(
    opts: { center: Vector3; followKey: string | null; followKind: EntityRef['kind']; duration: number; radius: number; height: number; turns: number; width: number; rampRow: number; runes: boolean; down: boolean; intensity: number },
    ctx: EmitContext,
    seed: number,
  ): boolean {
    let rec: Ribbon | null = null;
    for (let i = 0; i < this.recs.length; i += 1) {
      if (!this.recs[i].strip) {
        rec = this.recs[i];
        break;
      }
    }
    if (!rec) return false;
    const strip = this.strips.acquire('ribbon');
    if (!strip) return false;
    rec.strip = strip;
    rec.age = 0;
    rec.duration = Math.max(0.2, opts.duration);
    rec.rate = ctx.rate;
    rec.center.copy(opts.center);
    rec.followKey = opts.followKey;
    rec.followKind = opts.followKind;
    rec.radius = opts.radius;
    rec.height = opts.height;
    rec.turns = opts.turns;
    rec.down = opts.down;
    rec.rng.seed(seed);
    rec.phase = rec.rng.range(0, Math.PI * 2);
    rec.ctx.theme = ctx.theme;
    rec.ctx.sideColor = ctx.sideColor;
    rec.ctx.rate = ctx.rate;
    rec.ctx.countScale = ctx.countScale;
    rec.emitAcc = 0;
    strip.u.uRampRow.value = opts.rampRow;
    strip.u.uColor.value.setScalar(opts.intensity);
    strip.u.uWidth.value = opts.width;
    strip.u.uRunes.value = opts.runes ? 1 : 0;
    strip.u.uRuneSpacing.value = opts.width * 1.2;
    strip.u.uSeed.value = rec.rng.next() * 10;
    return true;
  }

  update(dt: number): void {
    for (const rec of this.recs) {
      const strip = rec.strip;
      if (!strip) continue;
      const step = dt * rec.rate;
      rec.age += step;
      const p = rec.age / rec.duration;
      if (p >= 1) {
        this.strips.release(strip);
        rec.strip = null;
        continue;
      }
      if (rec.followKey && this.anchors.base(rec.followKey, this.c)) rec.center.set(this.c.x, rec.center.y, this.c.z);
      const head = Math.min(1, p / 0.6);
      const tail = Math.max(0, (p - 0.25) / 0.75);
      strip.u.uAge.value = rec.age;
      strip.u.uOpacity.value = p > 0.85 ? (1 - p) / 0.15 : 1;
      let hx = 0;
      let hy = 0;
      let hz = 0;
      for (let i = 0; i < POINTS; i += 1) {
        const t = i / (POINTS - 1);
        const s = head + (tail - head) * t; // 0 base … 1 top
        const k = rec.down ? 1 - s : s;
        const ang = rec.phase + s * rec.turns * Math.PI * 2;
        const r = rec.radius * (1 - 0.25 * k);
        const x = rec.center.x + Math.cos(ang) * r;
        const y = rec.center.y + k * rec.height;
        const z = rec.center.z + Math.sin(ang) * r;
        if (i === 0) {
          hx = x;
          hy = y;
          hz = z;
        }
        strip.point(i, x, y, z, Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.02)) ** 0.6);
      }
      strip.commit(head - tail > 0.002 ? POINTS : 0);
      rec.emitAcc += step * 26 * rec.ctx.countScale;
      while (rec.emitAcc >= 1 && head < 1) {
        rec.emitAcc -= 1;
        emitOne(this.particles, 'glowMotes', hx, hy, hz, rec.rng.range(-0.3, 0.3), rec.rng.range(0.2, 0.8), rec.rng.range(-0.3, 0.3), rec.ctx, MOTE_TUNING);
      }
    }
  }

  clear(): void {
    for (const rec of this.recs) {
      if (rec.strip) this.strips.release(rec.strip);
      rec.strip = null;
    }
  }
}
