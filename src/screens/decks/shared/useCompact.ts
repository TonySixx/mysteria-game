import { useSyncExternalStore } from 'react';

/** Phone layouts (landscape phones are ~390 px tall, portrait phones ~390 px wide). */
export const COMPACT_QUERY = '(max-height: 520px), (max-width: 760px)';

interface Watched {
  subscribe: (notify: () => void) => () => void;
  matches: () => boolean;
}

/** One `MediaQueryList` per query, shared by every component (review L12). */
const watched = new Map<string, Watched>();

function watch(query: string): Watched {
  let entry = watched.get(query);
  if (entry) return entry;
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query) : null;
  entry = {
    subscribe: (notify) => {
      if (!mq) return () => {};
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    matches: () => mq?.matches ?? false,
  };
  watched.set(query, entry);
  return entry;
}

export function useMediaQuery(query: string): boolean {
  const { subscribe, matches } = watch(query);
  return useSyncExternalStore(subscribe, matches, () => false);
}

export const useCompact = (): boolean => useMediaQuery(COMPACT_QUERY);
