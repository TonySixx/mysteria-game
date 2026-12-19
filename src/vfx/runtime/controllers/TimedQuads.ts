import { Vector3 } from 'three';
import type { EntityRef } from '../../../domain/entities';
import type { AnchorResolver } from '../core/anchors';
import { GROUND_Y } from '../core/anchors';
import type { QuadItem, QuadOwner, QuadPool } from '../systems/QuadPool';

interface TimedQuad {
  item: QuadItem | null;
  age: number;
  duration: number;
  rate: number;
  followKey: string | null;
  followKind: EntityRef['kind'];
  ground: boolean;
  offset: Vector3;
  /** Spin of the quad (rad/s). */
  spin: number;
  /** Size growth per second (fraction of the start size). */
  grow: number;
  baseX: number;
  baseY: number;
}

export interface TimedQuadOptions {
  followKey?: string | null;
  followKind?: EntityRef['kind'];
  ground?: boolean;
  offset?: { x: number; y: number; z: number } | null;
  spin?: number;
  grow?: number;
}

/**
 * Drives quads whose whole animation lives in the shader (`uP` progress, `uAge` seconds):
 * flashes, shockwaves, sigils, decals, light pools, god-rays. CPU per frame: a few uniforms
 * and an optional anchor lookup for quads that follow a moving token.
 */
export class TimedQuads implements QuadOwner {
  private readonly recs: TimedQuad[] = [];
  private readonly tmp = new Vector3();

  constructor(
    private readonly pool: QuadPool,
    private readonly anchors: AnchorResolver,
    capacity: number,
  ) {
    for (let i = 0; i < capacity; i += 1) {
      this.recs.push({ item: null, age: 0, duration: 1, rate: 1, followKey: null, followKind: 'unit', ground: true, offset: new Vector3(), spin: 0, grow: 0, baseX: 1, baseY: 1 });
    }
  }

  /** Animates `item` for `duration` seconds (1× time); the quad is released at the end. */
  start(item: QuadItem, duration: number, rate: number, opts?: TimedQuadOptions): void {
    let rec: TimedQuad | null = null;
    for (let i = 0; i < this.recs.length; i += 1) {
      if (!this.recs[i].item) {
        rec = this.recs[i];
        break;
      }
    }
    if (!rec) {
      this.pool.release(item);
      return;
    }
    rec.item = item;
    item.owner = this;
    rec.age = 0;
    rec.duration = Math.max(0.01, duration);
    rec.rate = rate;
    rec.followKey = opts?.followKey ?? null;
    rec.followKind = opts?.followKind ?? 'unit';
    rec.ground = opts?.ground ?? true;
    const o = opts?.offset;
    rec.offset.set(o?.x ?? 0, o?.y ?? 0, o?.z ?? 0);
    rec.spin = opts?.spin ?? 0;
    rec.grow = opts?.grow ?? 0;
    rec.baseX = item.u.uSize.value.x;
    rec.baseY = item.u.uSize.value.y;
    item.u.uP.value = 0;
    item.u.uAge.value = 0;
  }

  update(dt: number): void {
    for (let i = 0; i < this.recs.length; i += 1) {
      const rec = this.recs[i];
      const item = rec.item;
      if (!item) continue;
      const step = dt * rec.rate;
      rec.age += step;
      const p = rec.age / rec.duration;
      if (p >= 1) {
        this.pool.release(item);
        rec.item = null;
        continue;
      }
      item.u.uP.value = p;
      item.u.uAge.value = rec.age;
      if (rec.spin !== 0) item.u.uRot.value += rec.spin * step;
      if (rec.grow !== 0) {
        const s = 1 + rec.grow * rec.age;
        item.u.uSize.value.set(rec.baseX * s, rec.baseY * s);
      }
      if (rec.followKey) {
        const ok = rec.ground ? this.anchors.base(rec.followKey, this.tmp) : this.anchors.hit(rec.followKey, rec.followKind, this.tmp);
        if (ok) {
          if (rec.ground) this.tmp.y = GROUND_Y;
          item.u.uCenter.value.copy(this.tmp).add(rec.offset);
        }
      }
    }
  }

  /** The pool took `item` for a more important layer (its tail is dropped). */
  stolen(item: QuadItem): void {
    for (let i = 0; i < this.recs.length; i += 1) {
      if (this.recs[i].item === item) {
        this.recs[i].item = null;
        return;
      }
    }
  }

  get active(): number {
    let n = 0;
    for (const rec of this.recs) if (rec.item) n += 1;
    return n;
  }

  clear(): void {
    for (const rec of this.recs) {
      if (rec.item) this.pool.release(rec.item);
      rec.item = null;
    }
  }
}
