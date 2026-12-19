import { href, navigate, routeTable, type NavigateOptions } from '../../app/router';
import { toast } from '../../ui/components/toastStore';

/**
 * Route ids other packages own. They are linked from the menus before every package has
 * delivered, so links must not crash when a route is not registered yet (`href()` throws for an
 * unknown id; `navigate()` only logs).
 */
export const ROUTES = {
  home: 'menu.home',
  login: 'auth.login',
  register: 'auth.register',
  reset: 'auth.reset',
  playAI: 'play.ai',
  playOnline: 'play.online',
  tutorial: 'tutorial.home',
  match: 'match.game',
  decks: 'decks.list',
  collection: 'collection.home',
  store: 'store.home',
  profile: 'profile.home',
  leaderboard: 'leaderboard.home',
  challenges: 'challenges.home',
  cardBacks: 'cosmetics.cardBacks',
  settings: 'settings',
} as const;

export type RouteKey = keyof typeof ROUTES;

/** The official community (PARITY 7, §1.1 row 16). Opened in a new tab. */
export const COMMUNITY_URL = 'https://discord.gg/E7MM4ys6fb';

export function hasRoute(id: string): boolean {
  return routeTable().has(id);
}

/** `href` for a route id, or `undefined` while that route is not registered. */
export function linkTo(id: string, params?: Record<string, string | number>): string | undefined {
  if (!hasRoute(id)) return undefined;
  try {
    return href(id, params);
  } catch {
    return undefined;
  }
}

/**
 * Navigates to a route id. A route that is not registered yet (another package has not
 * delivered it) explains itself instead of failing silently.
 */
export function go(id: string, params?: Record<string, string | number>, options?: NavigateOptions): boolean {
  if (!hasRoute(id)) {
    toast({ message: 'This part of Mysteria is not available yet.', tone: 'info', key: `missing-route-${id}` });
    return false;
  }
  navigate(id, params, options);
  return true;
}
