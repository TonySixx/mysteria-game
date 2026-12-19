/**
 * The data layer's public surface (ARCHITECTURE §12). Screens call `getServices()` and read
 * through the hooks in `src/data/react`; nothing outside `src/data/supabase/` touches Supabase.
 */
import { resourceCache } from './cache';
import type { Services } from './services';
import { SessionStore } from './session';
import { createSupabaseServices } from './supabase/services';
import { AFTER_MATCH_TAGS, withCache, type CachedServices } from './withCache';

export type * from './services';
export type * from './types';
export { DataError, isDataError, userMessage, DATA_ERROR_MESSAGES, type DataErrorCode } from './errors';
export * from './rules';
export { legalGateDecision, type LegalGateDecision, type LegalGateInfo, type LegalGateInput, type SessionState } from './session';
export { RESOURCE_KEYS, resources, type Resources } from './resources';
export type { ResourceSnapshot, ResourceDescriptor, ResourceTag } from './cache';

let services: Services | null = null;
let sessionStore: SessionStore | null = null;

/**
 * The app's data services (Supabase, cached). One switch point: replace a single service here
 * (e.g. `store` by a server-endpoint implementation) without touching screens.
 */
export function getServices(): Services {
  services ??= withCache(createSupabaseServices(), resourceCache());
  return services;
}

const disposeOf = (s: Services | null) => (s && 'dispose' in s ? (s as CachedServices).dispose() : undefined);

/**
 * Tests, the dev gallery and Storybook-like tools inject fakes. Pass `{ cached: true }` to get
 * the same cache behaviour as the app. `null` restores the default.
 */
export function setServices(next: Services | null, options: { cached?: boolean } = {}): void {
  disposeOf(services); // the previous wrapper's session listener (review I9)
  resourceCache().clear();
  sessionStore = null;
  services = next && options.cached ? withCache(next, resourceCache()) : next;
}

/** The session store behind `useSession`. */
export function getSessionStore(): SessionStore {
  sessionStore ??= new SessionStore(getServices().auth);
  return sessionStore;
}

/**
 * Call when a match ended: gold, rank, stats, challenge progress, history and card backs may have
 * changed. It takes no match summary on purpose — whether the game counted (short game, daily caps)
 * or was recorded late (`delayed`) only changes what the server returns, so a plain re-read is right
 * in every case.
 */
export function refreshAfterMatch(): void {
  resourceCache().invalidate(AFTER_MATCH_TAGS);
}
