/**
 * Navigation helpers for the WP-MENUS-B screens: links to areas other packages own (decks, store,
 * play) only show once their route is registered, so no button leads nowhere.
 */
import { navigate, routeTable } from '../../../app/router';

export function hasRoute(id: string): boolean {
  try {
    return routeTable().has(id);
  } catch {
    return false;
  }
}

/** Navigates to a route id if it exists; returns whether it did. */
export function go(id: string, params?: Record<string, string | number>): boolean {
  if (!hasRoute(id)) return false;
  navigate(id, params);
  return true;
}
