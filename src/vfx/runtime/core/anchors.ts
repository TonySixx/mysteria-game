import { Vector3, type Camera } from 'three';
import type { EntityRef } from '../../../domain/entities';
import { entityKey } from '../../../domain/entities';
import type { Side } from '../../../domain/types';
import { anchorPosition } from '../../../scene/anchors/anchors';
import { rowZ } from '../../../scene/layout/boardLayout';
import { HERO, TOKEN } from '../../../scene/layout/dimensions';

/** Height above an entity's anchor origin where effects hit (token / medallion top). */
export const ENTITY_HIT_HEIGHT = { unit: TOKEN.height + 0.12, hero: HERO.height + 0.18, card: 0 } as const;

/** Table surface height for ground layers (decals, rings, light pools) — just above the stone. */
export const GROUND_Y = 0.025;

/**
 * Resolves anchors to world positions. Entity lookups go through `scene/anchors` (live token
 * position, else last known for ~10 s, else layout fallback). Keys are precomputed strings so
 * per-frame re-resolution (`follow`) allocates nothing.
 */
export class AnchorResolver {
  constructor(private readonly lookup: (key: string, out: Vector3) => boolean = anchorPosition) {}

  key(ref: EntityRef): string {
    return entityKey(ref);
  }

  /** Base (origin) of an entity: where it stands on the table. */
  base(key: string, out: Vector3): boolean {
    return this.lookup(key, out);
  }

  /** Point where effects hit the entity (token top). */
  hit(key: string, kind: EntityRef['kind'], out: Vector3): boolean {
    if (!this.lookup(key, out)) return false;
    out.y += ENTITY_HIT_HEIGHT[kind];
    return true;
  }

  /** Centre of one side's unit row (rows are not symmetric: `rowZ(side)`). */
  side(side: Side, out: Vector3): Vector3 {
    return out.set(0, ENTITY_HIT_HEIGHT.unit, rowZ(side));
  }

  /** A point `depth` world units in front of the camera at normalised screen coords (−1…1). */
  screen(camera: Camera, x: number, y: number, depth: number, out: Vector3, tmp: Vector3): Vector3 {
    tmp.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    return out.copy(camera.position).addScaledVector(tmp, depth);
  }
}
