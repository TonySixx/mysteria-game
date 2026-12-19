/**
 * Invisible pointer colliders (ARCHITECTURE §5): every interactive board piece registers a
 * simple proxy mesh (cylinder per token, box per card) on three.js layer 1, which the camera
 * never renders. BoardInput raycasts only these, never the detailed meshes, VFX or decor.
 */
import { useCallback } from 'react';
import type { Object3D } from 'three';
import type { InstanceId, Side } from '../../../domain/types';

export const PROXY_LAYER = 1;

export type ProxyTarget =
  | { kind: 'hand'; id: InstanceId }
  | { kind: 'unit'; side: Side; id: InstanceId }
  | { kind: 'hero'; side: Side }
  | { kind: 'heroPower'; side: Side }
  | { kind: 'secret'; side: Side; index: number }
  | { kind: 'endTurn' }
  | { kind: 'cancel' }
  | { kind: 'deck'; side: Side };

export class ProxyRegistry {
  private readonly targets = new Map<Object3D, ProxyTarget>();
  readonly objects: Object3D[] = [];

  register(object: Object3D, target: ProxyTarget): () => void {
    object.layers.set(PROXY_LAYER);
    this.targets.set(object, target);
    this.objects.push(object);
    return () => {
      this.targets.delete(object);
      const i = this.objects.indexOf(object);
      if (i !== -1) this.objects.splice(i, 1);
    };
  }

  targetOf(object: Object3D): ProxyTarget | undefined {
    return this.targets.get(object);
  }

  /** Current target of an object, updated in place (a proxy whose entity changed). */
  update(object: Object3D, target: ProxyTarget): void {
    if (this.targets.has(object)) this.targets.set(object, target);
  }
}

const registries = new WeakMap<object, ProxyRegistry>();

/** One registry per match controller (keyed by any stable object). */
export function proxyRegistryFor(owner: object): ProxyRegistry {
  let r = registries.get(owner);
  if (!r) {
    r = new ProxyRegistry();
    registries.set(owner, r);
  }
  return r;
}

/** Ref callback that registers a proxy mesh for `target` while mounted. */
export function useProxyRef(registry: ProxyRegistry, target: ProxyTarget): (object: Object3D | null) => void | (() => void) {
  // The callback identity follows the target's identity fields so re-renders do not re-register.
  const key = proxyKey(target);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((object: Object3D | null) => (object ? registry.register(object, target) : undefined), [registry, key]);
}

export function proxyKey(t: ProxyTarget): string {
  switch (t.kind) {
    case 'hand':
      return `hand:${t.id}`;
    case 'unit':
      return `unit:${t.side}:${t.id}`;
    case 'hero':
    case 'heroPower':
    case 'deck':
      return `${t.kind}:${t.side}`;
    case 'secret':
      return `secret:${t.side}:${t.index}`;
    case 'endTurn':
    case 'cancel':
      return t.kind;
  }
}
