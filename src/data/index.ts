import type { Services } from './services';
import { createSupabaseServices } from './supabase/services';

export type * from './services';
export type * from './types';

let services: Services | null = null;

/**
 * The app's data services. One switch point: replace a single service here (e.g. `store` by a
 * server-endpoint implementation) without touching screens.
 */
export function getServices(): Services {
  services ??= createSupabaseServices();
  return services;
}

/** Tests and the dev playground inject fakes. */
export function setServices(next: Services | null): void {
  services = next;
}
