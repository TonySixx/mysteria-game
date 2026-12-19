import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuality } from '../quality/qualityStore';
import { cx } from '../ui/cx';
import paintedUrl from '../ui/art/backdrop-menu.webp';
import tinyUrl from '../ui/art/backdrop-menu-tiny.webp';
import type { RouteBackdrop } from './routeTypes';
import { canUseWebGL, useSceneStore } from './sceneStore';
import styles from './BackdropHost.module.css';

const SceneCanvas = lazy(() => import('./scene/SceneCanvas'));

/** Built-time check: has WP-ASSET-MENU-PACK delivered the 3D menu backdrop yet? */
const MENU_BACKDROP_AVAILABLE = Object.keys(import.meta.glob('../scene/backdrops/MenuBackdrop.tsx')).length > 0;

function afterFirstPaint(fn: () => void): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback(fn, { timeout: 1500 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 300);
  return () => window.clearTimeout(id);
}

/**
 * Background of every screen: the painted sanctum (instant, tiny blurred preview first), the
 * 3D menu backdrop faded in once it rendered (not on the `low` tier), or the screen's own 3D
 * content (`scene` routes). The canvas stays mounted once created; `plain` covers it.
 */
export function BackdropHost({ kind }: { kind: RouteBackdrop }) {
  const tier = useQuality((s) => s.tier);
  const status = useSceneStore((s) => s.status);
  const hasContent = useSceneStore((s) => s.content !== null);
  const [paintedLoaded, setPaintedLoaded] = useState(false);
  const [idleReady, setIdleReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  const immediate = kind === 'scene' || hasContent;
  const wants3d = immediate || (kind === 'menu' && MENU_BACKDROP_AVAILABLE && tier !== 'low');
  const webgl = wants3d && canUseWebGL();
  // Once created, the canvas stays (re-creating a WebGL context per screen is slow).
  if (!mounted && webgl && (immediate || idleReady)) setMounted(true);

  useEffect(() => {
    if (!wants3d || immediate || idleReady) return;
    return afterFirstPaint(() => setIdleReady(true));
  }, [wants3d, immediate, idleReady]);

  useEffect(() => {
    if (wants3d && !webgl) useSceneStore.setState({ status: 'unavailable', error: 'WebGL is not available' });
    else if (mounted && useSceneStore.getState().status === 'idle') useSceneStore.setState({ status: 'loading' });
  }, [wants3d, webgl, mounted]);

  const canvasVisible = mounted && status === 'ready' && kind !== 'plain' && (immediate || (kind === 'menu' && tier !== 'low'));

  return (
    <div className={styles.host} aria-hidden="true">
      <div className={cx(styles.painted, kind !== 'menu' && styles.hidden)}>
        <img className={styles.tiny} src={tinyUrl} alt="" draggable={false} />
        <img className={cx(styles.full, paintedLoaded && styles.loaded)} src={paintedUrl} alt="" draggable={false} decoding="async" onLoad={() => setPaintedLoaded(true)} />
      </div>
      {mounted && status !== 'unavailable' && (
        <div className={cx(styles.canvas, canvasVisible && styles.visible)}>
          <Suspense fallback={null}>
            <SceneCanvas backdrop={kind === 'menu'} />
          </Suspense>
        </div>
      )}
      <div className={cx(styles.plain, kind === 'plain' && styles.visible)} />
      <div className={styles.vignette} />
    </div>
  );
}
