import { Vector3 } from 'three';
import type { EffectLayer } from '../../types';
import type { ElementTheme } from '../../themes';
import { normalize, perpendicular } from '../core/math';
import { SeededRng } from '../core/random';
import type { StripItem, StripPool, StripMode } from '../systems/StripPool';
import { RAMP } from '../textures/atlasLayout';

type BeamLayer = Extract<EffectLayer, { kind: 'beam' }>;

const MAIN_POINTS = 22;
const BRANCH_POINTS = 9;
/** Strips kept free when adding lightning branches. */
const STRIP_RESERVE = 4;
const MAX_BRANCHES = 3;

interface Beam {
  active: boolean;
  age: number;
  duration: number;
  rate: number;
  style: BeamLayer['style'];
  from: Vector3;
  to: Vector3;
  width: number;
  main: StripItem | null;
  branches: (StripItem | null)[];
  branchCount: number;
  regen: number;
  rng: SeededRng;
  /** Jagged offsets per main point (regenerated for lightning). */
  jag: Float32Array;
  branchFrom: Int8Array;
  branchDir: Float32Array;
}

/**
 * Beams between two points: jagged branching lightning (re-rolled every 50 ms), a soft holy
 * shaft, a twisting arcane stream, a smoky shadow tendril. The beam shoots out from `from`
 * to `to` in its first moments, holds and fades.
 */
export class Beams {
  private readonly recs: Beam[] = [];
  private readonly axis = new Vector3();
  private readonly n1 = new Vector3();
  private readonly n2 = new Vector3();
  private readonly p = new Vector3();

  constructor(
    private readonly strips: StripPool,
    capacity: number,
  ) {
    for (let i = 0; i < capacity; i += 1) {
      this.recs.push({
        active: false,
        age: 0,
        duration: 0.3,
        rate: 1,
        style: 'lightning',
        from: new Vector3(),
        to: new Vector3(),
        width: 0.2,
        main: null,
        branches: [null, null, null],
        branchCount: 0,
        regen: 0,
        rng: new SeededRng(),
        jag: new Float32Array(MAIN_POINTS * 2),
        branchFrom: new Int8Array(MAX_BRANCHES),
        branchDir: new Float32Array(MAX_BRANCHES * 2),
      });
    }
  }

  fire(layer: BeamLayer, from: Vector3, to: Vector3, theme: ElementTheme, intensity: number, rate: number, seed: number): boolean {
    let rec: Beam | null = null;
    for (const r of this.recs) {
      if (!r.active) {
        rec = r;
        break;
      }
    }
    // Pool full: the most finished beam makes room (a hop is never dropped).
    if (!rec) {
      rec = this.mostFinished();
      if (!rec) return false;
      this.finish(rec);
    }
    const mode: StripMode = layer.style;
    let main = this.strips.acquire(mode);
    // Strips short: take branches of other beams first, then the most finished beam.
    if (!main && this.dropBranch()) main = this.strips.acquire(mode);
    if (!main) {
      const old = this.mostFinished();
      if (old) this.finish(old);
      main = this.strips.acquire(mode);
    }
    if (!main) return false;
    rec.active = true;
    rec.age = 0;
    rec.regen = 0;
    rec.duration = Math.max(0.05, layer.duration);
    rec.rate = rate;
    rec.style = layer.style;
    rec.from.copy(from);
    rec.to.copy(to);
    rec.rng.seed(seed);
    rec.width = layer.width ?? (layer.style === 'lightning' ? 0.34 : layer.style === 'holy' ? 0.8 : 0.45);
    rec.main = main;
    const ramp = layer.style === 'lightning' ? RAMP[theme.ramp] : layer.style === 'holy' ? RAMP.holy : layer.style === 'arcane' ? RAMP.arcane : RAMP.shadow;
    main.u.uRampRow.value = ramp;
    main.u.uColor.value.setScalar(intensity);
    main.u.uWidth.value = rec.width;
    main.u.uSeed.value = rec.rng.next() * 10;
    rec.branchCount = 0;
    if (layer.style === 'lightning') {
      const wanted = Math.min(MAX_BRANCHES, layer.branches ?? 2);
      for (let b = 0; b < wanted; b += 1) {
        // Branches are decoration: leave strips for trails, ribbons and other beams.
        if (this.strips.free <= STRIP_RESERVE) break;
        const s = this.strips.acquire('lightning');
        if (!s) break;
        s.u.uRampRow.value = ramp;
        s.u.uColor.value.setScalar(intensity * 0.8);
        s.u.uWidth.value = rec.width * 0.55;
        s.u.uSeed.value = rec.rng.next() * 10;
        rec.branches[b] = s;
        rec.branchCount += 1;
      }
    }
    this.reroll(rec);
    return true;
  }

  private mostFinished(): Beam | null {
    let best: Beam | null = null;
    let bestP = -1;
    for (const r of this.recs) {
      if (!r.active) continue;
      const p = r.age / r.duration;
      if (p > bestP) {
        bestP = p;
        best = r;
      }
    }
    return best;
  }

  /** Frees one branch strip of the beam with the most branches. */
  private dropBranch(): boolean {
    let best: Beam | null = null;
    for (const r of this.recs) if (r.active && r.branchCount > 0 && (!best || r.branchCount > best.branchCount)) best = r;
    if (!best) return false;
    best.branchCount -= 1;
    const s = best.branches[best.branchCount];
    if (s) this.strips.release(s);
    best.branches[best.branchCount] = null;
    return true;
  }

  private reroll(rec: Beam): void {
    const r = rec.rng;
    const amp = rec.style === 'lightning' ? 0.3 : 0;
    // Random walk with pinned endpoints: jagged but continuous.
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < MAIN_POINTS; i += 1) {
      ax += r.range(-1, 1) * amp;
      ay += r.range(-1, 1) * amp;
      const pin = Math.sin((Math.PI * i) / (MAIN_POINTS - 1));
      rec.jag[i * 2] = ax * pin;
      rec.jag[i * 2 + 1] = ay * pin;
    }
    for (let b = 0; b < rec.branchCount; b += 1) {
      rec.branchFrom[b] = Math.floor(r.range(0.2, 0.7) * MAIN_POINTS);
      rec.branchDir[b * 2] = r.range(-1, 1);
      rec.branchDir[b * 2 + 1] = r.range(-1, 1);
    }
  }

  update(dt: number): void {
    for (const rec of this.recs) {
      if (!rec.active || !rec.main) continue;
      const step = dt * rec.rate;
      rec.age += step;
      const p = rec.age / rec.duration;
      if (p >= 1) {
        this.finish(rec);
        continue;
      }
      if (rec.style === 'lightning') {
        rec.regen += step;
        if (rec.regen >= 0.05) {
          rec.regen = 0;
          this.reroll(rec);
        }
      }
      const reach = Math.min(1, rec.age / (rec.style === 'lightning' ? 0.05 : 0.14));
      const fade = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
      this.axis.subVectors(rec.to, rec.from);
      const len = normalize(this.axis);
      perpendicular(this.n1, this.axis);
      this.n2.crossVectors(this.axis, this.n1);
      const main = rec.main;
      main.u.uAge.value = rec.age;
      main.u.uOpacity.value = fade;
      const wob = rec.style === 'arcane' ? 0.18 : rec.style === 'shadow' ? 0.22 : 0;
      for (let i = 0; i < MAIN_POINTS; i += 1) {
        // Index 0 is the strip head: the far end of what has been reached so far.
        const t = (1 - i / (MAIN_POINTS - 1)) * reach;
        const k = Math.round(t * (MAIN_POINTS - 1));
        const w = Math.sin(t * Math.PI * 3 - rec.age * 9) * wob * Math.sin(Math.PI * t);
        this.p
          .copy(rec.from)
          .addScaledVector(this.axis, t * len)
          .addScaledVector(this.n1, rec.jag[k * 2] + w)
          .addScaledVector(this.n2, rec.jag[k * 2 + 1]);
        const taper = rec.style === 'holy' ? 1 : 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05));
        main.point(i, this.p.x, this.p.y, this.p.z, taper);
      }
      main.commit(MAIN_POINTS);
      for (let b = 0; b < rec.branchCount; b += 1) {
        const s = rec.branches[b];
        if (!s) continue;
        s.u.uAge.value = rec.age;
        s.u.uOpacity.value = reach >= 1 ? fade : 0;
        const start = rec.branchFrom[b];
        const st = start / (MAIN_POINTS - 1);
        const bx = rec.branchDir[b * 2];
        const by = rec.branchDir[b * 2 + 1];
        const blen = len * 0.3;
        for (let i = 0; i < BRANCH_POINTS; i += 1) {
          const t = 1 - i / (BRANCH_POINTS - 1); // head = far end
          const along = st * len + t * blen * 0.7;
          const jx = rec.jag[start * 2] + bx * t * blen * 0.6 + (i % 2 ? 0.06 : -0.06) * t;
          const jy = rec.jag[start * 2 + 1] + by * t * blen * 0.6;
          this.p.copy(rec.from).addScaledVector(this.axis, along).addScaledVector(this.n1, jx).addScaledVector(this.n2, jy);
          s.point(i, this.p.x, this.p.y, this.p.z, 1 - t * 0.7);
        }
        s.commit(BRANCH_POINTS);
      }
    }
  }

  private finish(rec: Beam): void {
    rec.active = false;
    if (rec.main) this.strips.release(rec.main);
    rec.main = null;
    for (let b = 0; b < rec.branchCount; b += 1) {
      const s = rec.branches[b];
      if (s) this.strips.release(s);
      rec.branches[b] = null;
    }
    rec.branchCount = 0;
  }

  clear(): void {
    for (const rec of this.recs) if (rec.active) this.finish(rec);
  }
}
