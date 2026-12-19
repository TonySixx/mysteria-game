import { useSyncExternalStore } from 'react';

/** Portrait phones: the header has no room for the gold counter next to the title (review M12). */
export const PHONE_PORTRAIT = '(max-width: 600px)';

const lists = new Map<string, MediaQueryList | null>();

function list(query: string): MediaQueryList | null {
  if (!lists.has(query)) lists.set(query, typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);
  return lists.get(query) ?? null;
}

/** Whether a media query matches, kept up to date (false where `matchMedia` is missing, e.g. jsdom). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = list(query);
      mq?.addEventListener('change', notify);
      return () => mq?.removeEventListener('change', notify);
    },
    () => list(query)?.matches ?? false,
    () => false,
  );
}
