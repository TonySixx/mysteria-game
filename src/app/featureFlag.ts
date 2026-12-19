/**
 * Which client to boot: the legacy app (default until 2.0 reaches parity) or the 2.0 shell.
 *
 *   ?v2=1  → 2.0, and remembered in localStorage (`mysteria.v2`) so links/reloads stay in 2.0
 *   ?v2=0  → legacy, and forgets the choice
 *   VITE_DEFAULT_APP=v2 at build time flips the default (the launch switch)
 *
 * Until the flip, `?v2=1` works only where 2.0 may be previewed: the dev server and builds
 * made with VITE_V2_PREVIEW=true (preview deployments). A production build ignores it and
 * clears a remembered choice, so real players can never land on a half-built 2.0 that writes
 * real data (architecture review F2).
 *
 * Plain TS without React so `src/index.jsx` can import it without pulling 2.0 code.
 */
export type AppVersion = 'legacy' | 'v2';

export const V2_STORAGE_KEY = 'mysteria.v2';

type FlagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function safeStorage(get: () => FlagStorage | null): FlagStorage | null {
  try {
    return get();
  } catch {
    return null; // storage disabled (privacy mode, sandboxed iframe)
  }
}

export function resolveAppVersion(
  search: string,
  getStorage: () => FlagStorage | null = () => window.localStorage,
  envDefault: string | undefined = import.meta.env.VITE_DEFAULT_APP,
  previewAllowed: boolean = v2PreviewAllowed(),
): AppVersion {
  const storage = safeStorage(getStorage);
  if (envDefault !== 'v2' && !previewAllowed) {
    try {
      storage?.removeItem(V2_STORAGE_KEY);
    } catch {
      // ignore
    }
    return 'legacy';
  }
  const param = new URLSearchParams(search).get('v2');
  try {
    if (param === '1') {
      storage?.setItem(V2_STORAGE_KEY, '1');
      return 'v2';
    }
    if (param === '0') {
      storage?.removeItem(V2_STORAGE_KEY);
      return 'legacy';
    }
    if (storage?.getItem(V2_STORAGE_KEY) === '1') return 'v2';
  } catch {
    // ignore storage errors, fall through to the build default
  }
  return envDefault === 'v2' ? 'v2' : 'legacy';
}

/** Dev server, or a build made with VITE_V2_PREVIEW=true. */
export function v2PreviewAllowed(): boolean {
  const env = import.meta.env as Record<string, unknown>;
  return env.DEV === true || env.VITE_V2_PREVIEW === 'true';
}

/**
 * Dev tool requested with `?dev=<name>` (lower-case letters, digits, dashes), or null. Which tools
 * exist is decided by `app/devTools.ts` (folder registry, sandbox-enabled builds only).
 */
export function requestedDevTool(search: string): string | null {
  const name = new URLSearchParams(search).get('dev');
  return name && /^[a-z0-9][a-z0-9-]*$/.test(name) ? name : null;
}
