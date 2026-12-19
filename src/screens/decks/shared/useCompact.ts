import { useSyncExternalStore } from 'react';

/** Phone layouts (landscape phones are ~390 px tall, portrait phones ~390 px wide). */
export const COMPACT_QUERY = '(max-height: 520px), (max-width: 760px)';

const subscribe = (query: string) => (notify: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(query);
  mq.addEventListener('change', notify);
  return () => mq.removeEventListener('change', notify);
};

const cache = new Map<string, (notify: () => void) => () => void>();

export function useMediaQuery(query: string): boolean {
  let sub = cache.get(query);
  if (!sub) {
    sub = subscribe(query);
    cache.set(query, sub);
  }
  return useSyncExternalStore(
    sub,
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}

export const useCompact = (): boolean => useMediaQuery(COMPACT_QUERY);
