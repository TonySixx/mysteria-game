import { useCallback, useSyncExternalStore } from 'react';
import { toast } from '../../ui/components/toastStore';

function subscribe(listener: () => void): () => void {
  document.addEventListener('fullscreenchange', listener);
  return () => document.removeEventListener('fullscreenchange', listener);
}

const isFullscreen = () => typeof document !== 'undefined' && document.fullscreenElement != null;
const serverSnapshot = () => false;

/**
 * PARITY 7: the menu's fullscreen toggle. `supported` is false where the page cannot go
 * fullscreen (iPhone Safari, some embedded browsers); the button is hidden there.
 */
export function useFullscreen() {
  const active = useSyncExternalStore(subscribe, isFullscreen, serverSnapshot);
  const supported = typeof document !== 'undefined' && document.fullscreenEnabled === true && typeof document.documentElement.requestFullscreen === 'function';
  const toggle = useCallback(() => {
    const request = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    request.catch(() => toast({ message: 'The browser did not allow fullscreen here.', tone: 'info', key: 'fullscreen' }));
  }, []);
  return { active, supported, toggle };
}
