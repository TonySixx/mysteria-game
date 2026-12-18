/**
 * Recovers from `vite:preloadError`: after a deploy, a tab that is still running the previous build
 * asks for lazy chunks whose hashed files no longer exist. Reloading once picks up the new build.
 *
 * Loop guard: the reload is done at most once per missing file per browser session (remembered in
 * sessionStorage). If the same file is still missing after the reload, the deploy itself is broken,
 * so the error is left to surface instead of reloading forever. Without sessionStorage there is no
 * reload at all.
 */

const STORAGE_PREFIX = 'mysteria:preload-reload:';

export interface PreloadRecoveryOptions {
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  reload?: () => void;
}

/** The asset URL named in a dynamic-import / preload failure, or "unknown". */
export function failedAssetKey(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const match = /(https?:\/\/[^\s'"]+|\/[^\s'"]+\.(?:js|mjs|css))/.exec(message);
  return match ? match[1] : 'unknown';
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Installs the handler; returns a function that removes it. */
export function installPreloadErrorRecovery(options: PreloadRecoveryOptions = {}): () => void {
  const target = options.target ?? window;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const reload = options.reload ?? (() => window.location.reload());

  const onPreloadError = (event: Event) => {
    if (!storage) return;
    const key = STORAGE_PREFIX + failedAssetKey((event as Event & { payload?: unknown }).payload);
    try {
      if (storage.getItem(key)) return; // already reloaded once for this file: let the error surface
      storage.setItem(key, String(Date.now()));
    } catch {
      return;
    }
    event.preventDefault(); // stop Vite from rethrowing; the page is about to reload
    reload();
  };

  target.addEventListener('vite:preloadError', onPreloadError);
  return () => target.removeEventListener('vite:preloadError', onPreloadError);
}
