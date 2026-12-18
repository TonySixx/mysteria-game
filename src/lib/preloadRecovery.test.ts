import { afterEach, describe, expect, it, vi } from 'vitest';
import { failedAssetKey, installPreloadErrorRecovery } from './preloadRecovery';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function preloadError(message: string) {
  const event = new Event('vite:preloadError', { cancelable: true }) as Event & { payload: Error };
  event.payload = new Error(message);
  return event;
}

describe('preload error recovery', () => {
  let dispose: (() => void) | undefined;
  afterEach(() => dispose?.());

  it('extracts the missing asset from the error message', () => {
    expect(failedAssetKey(new Error('Failed to fetch dynamically imported module: https://x.app/assets/Board-abc.js')))
      .toBe('https://x.app/assets/Board-abc.js');
    expect(failedAssetKey(new Error('Unable to preload CSS for /assets/Board-abc.css'))).toBe('/assets/Board-abc.css');
    expect(failedAssetKey(undefined)).toBe('unknown');
  });

  it('reloads once per missing file, then lets the error surface', () => {
    const target = new EventTarget();
    const reload = vi.fn();
    dispose = installPreloadErrorRecovery({ target: target as unknown as Window, storage: memoryStorage(), reload });

    const first = preloadError('Failed to fetch dynamically imported module: /assets/Board-abc.js');
    target.dispatchEvent(first);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);

    const again = preloadError('Failed to fetch dynamically imported module: /assets/Board-abc.js');
    target.dispatchEvent(again);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(again.defaultPrevented).toBe(false);

    target.dispatchEvent(preloadError('Failed to fetch dynamically imported module: /assets/Menu-def.js'));
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads without session storage', () => {
    const target = new EventTarget();
    const reload = vi.fn();
    dispose = installPreloadErrorRecovery({ target: target as unknown as Window, storage: null, reload });
    target.dispatchEvent(preloadError('Failed to fetch dynamically imported module: /assets/Board-abc.js'));
    expect(reload).not.toHaveBeenCalled();
  });
});
