import { routeTable } from './router';

/** Query key that carries a deep link through sign-in (`/login?next=/play/online`). */
export const RETURN_PARAM = 'next';

/**
 * The path to open after sign-in, or null when `raw` is not a safe one. Accepted: a plain
 * same-site path (no scheme, no host, no `//`, no backslash, no query or fragment, no control
 * characters, no encoded slash or backslash; decoded once only) that matches a registered route
 * for signed-in players. Anything else — another site, a guest or public screen, an unknown path —
 * is refused, so `next` can never become an open redirect.
 */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 256) return null;
  if (/%(2f|5c)/i.test(raw)) return null;
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return null;
  }
  // A second layer of encoding would only be decoded by someone else later: refuse it.
  if (/%[0-9a-f]{2}/i.test(path)) return null;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (/[\\?#@\s]/.test(path) || [...path].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  if (path.split('/').some((segment) => segment === '..' || segment === '.')) return null;
  const match = routeTable().match(path);
  if (!match || (match.route.access ?? 'authed') !== 'authed') return null;
  return path;
}
