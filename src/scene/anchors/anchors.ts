/**
 * World anchors: where an entity is on screen right now. Tokens, heroes, cards and props
 * register their Object3D under `entityKey()` (`unit:<id>`, `hero:self`, `card:<id>`) or a
 * prop key (`prop:deck:self`, `prop:endTurn`). VFX, floating numbers, aiming arrows and HTML
 * overlays (HUD bubbles, tooltips) look positions up here — never in the snapshot — so effects
 * land where the token is drawn even mid-animation. When an anchor unmounts (unit died), its
 * last world position is kept for a while so effects can still finish on it.
 */
import { useCallback } from 'react';
import { Vector3, type Object3D } from 'three';
import type { EntityRef } from '../../domain/entities';
import { entityKey } from '../../domain/entities';
import { deckPosition, endTurnPosition, heroPosition } from '../layout/boardLayout';

const live = new Map<string, Object3D>();
const lastKnown = new Map<string, { position: Vector3; at: number }>();
const LAST_KNOWN_MS = 10_000;

export function registerAnchor(key: string, object: Object3D): () => void {
  live.set(key, object);
  return () => {
    if (live.get(key) !== object) return;
    live.delete(key);
    const position = new Vector3();
    object.getWorldPosition(position);
    lastKnown.set(key, { position, at: performance.now() });
  };
}

/** Writes the anchor's world position into `out`. False when nothing is known about it. */
export function anchorPosition(keyOrRef: string | EntityRef, out: Vector3): boolean {
  const key = typeof keyOrRef === 'string' ? keyOrRef : entityKey(keyOrRef);
  const object = live.get(key);
  if (object) {
    object.getWorldPosition(out);
    return true;
  }
  const known = lastKnown.get(key);
  if (known && performance.now() - known.at < LAST_KNOWN_MS) {
    out.copy(known.position);
    return true;
  }
  // Static layout fallbacks (before the first frame, or for props without a model yet).
  const fallback = layoutFallback(key);
  if (fallback) {
    out.set(fallback[0], fallback[1], fallback[2]);
    return true;
  }
  return false;
}

function layoutFallback(key: string): readonly [number, number, number] | null {
  if (key === 'hero:self') return heroPosition('self');
  if (key === 'hero:opponent') return heroPosition('opponent');
  if (key === 'prop:deck:self') return deckPosition('self');
  if (key === 'prop:deck:opponent') return deckPosition('opponent');
  if (key === 'prop:endTurn') return endTurnPosition();
  return null;
}

/** Ref callback that registers an Object3D as an anchor while mounted. */
export function useAnchor(key: string): (object: Object3D | null) => void {
  return useCallback(
    (object: Object3D | null) => {
      if (!object) return;
      return registerAnchor(key, object);
    },
    [key],
  );
}

/** Test/dev helper. */
export function clearAnchors(): void {
  live.clear();
  lastKnown.clear();
}
