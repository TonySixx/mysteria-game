/**
 * Which client to boot. Mysteria 2.0 is the default on every route; the legacy 1.x app stays
 * reachable until its removal:
 *
 *   (no parameter) → 2.0
 *   ?v2=1          → 2.0 (old links, tests and tools still carry it; nothing needs it any more)
 *   ?v2=0          → legacy 1.x, for that page load only (not remembered: a reload without the
 *                    parameter, or any link into the 2.0 app, is 2.0 again)
 *
 * Nothing is stored. Navigation inside 2.0 does not carry the parameter (`app/router.ts`).
 * Plain TS without React so `src/index.jsx` can import it without pulling 2.0 code.
 */
export type AppVersion = 'legacy' | 'v2';

export function resolveAppVersion(search: string): AppVersion {
  return new URLSearchParams(search).get('v2') === '0' ? 'legacy' : 'v2';
}

/**
 * Dev tool requested with `?dev=<name>` (lower-case letters, digits, dashes), or null. Which tools
 * exist is decided by `app/devTools.ts` (folder registry, sandbox-enabled builds only).
 */
export function requestedDevTool(search: string): string | null {
  const name = new URLSearchParams(search).get('dev');
  return name && /^[a-z0-9][a-z0-9-]*$/.test(name) ? name : null;
}
