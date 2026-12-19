import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { resourceCache, type ResourceCache, type ResourceDescriptor, type ResourceSnapshot } from '../cache';

export interface ResourceState<T> extends ResourceSnapshot<T> {
  /** First load in progress and nothing to show yet. */
  loading: boolean;
  /** Loads again now (e.g. a "Try again" button). Never rejects; the error lands in `error`. */
  reload: () => Promise<void>;
}

const noop = () => undefined;
const EMPTY: ResourceSnapshot<never> = Object.freeze({ data: undefined, error: null, status: 'idle', fetching: false, stale: false, updatedAt: 0 });

/**
 * Loads and caches one resource (ARCHITECTURE §12): shows cached data immediately, refreshes it
 * in the background when stale (stale-while-revalidate), shares one request between all
 * components using the same key, and refreshes after `invalidate` of one of its tags.
 *
 * The descriptor may be a new object every render; its `key` is the identity. Pass `null` to
 * load nothing (e.g. while signed out). Prefer the typed hooks in `data/react/hooks.ts`.
 */
export function useResource<T>(descriptor: ResourceDescriptor<T> | null, cache: ResourceCache = resourceCache()): ResourceState<T> {
  const key = descriptor?.key ?? null;
  const latest = useRef(descriptor);
  useEffect(() => {
    latest.current = descriptor;
  });

  const subscribe = useCallback((listener: () => void) => (key ? cache.subscribe(key, listener) : noop), [cache, key]);
  const getSnapshot = useCallback(() => (key ? cache.read<T>(key) : (EMPTY as ResourceSnapshot<T>)), [cache, key]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Load on first use, after invalidation (`stale`) and after a cache clear (`idle`). Not after
  // an error: retrying is the user's choice (`reload`), so a failing request cannot loop.
  const idle = snapshot.status === 'idle';
  useEffect(() => {
    const current = latest.current;
    if (current && current.key === key) cache.ensure(current);
  }, [cache, key, snapshot.stale, idle]);

  const reload = useCallback(async () => {
    const current = latest.current;
    if (!current) return;
    await cache.fetch(current, { force: true }).catch(() => undefined);
  }, [cache]);

  return { ...snapshot, loading: snapshot.status === 'loading' && snapshot.data === undefined, reload };
}
