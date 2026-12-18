/**
 * Which client to boot: the legacy app (default until 2.0 reaches parity) or the 2.0 shell.
 *
 *   ?v2=1  → 2.0, and remembered in localStorage (`mysteria.v2`) so links/reloads stay in 2.0
 *   ?v2=0  → legacy, and forgets the choice
 *   VITE_DEFAULT_APP=v2 at build time flips the default (the launch switch)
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
): AppVersion {
  const storage = safeStorage(getStorage);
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

/** Dev tools inside the 2.0 shell (`?dev=playground`); only honoured in sandbox-enabled builds. */
export type DevTool = 'playground';

export function requestedDevTool(search: string): DevTool | null {
  return new URLSearchParams(search).get('dev') === 'playground' ? 'playground' : null;
}
