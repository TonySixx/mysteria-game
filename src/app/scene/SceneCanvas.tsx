import { Component, Suspense, lazy, useEffect, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { DefaultLoadingManager } from 'three';
import { log } from '../../core/log';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { useSceneStore } from '../sceneStore';

/**
 * Lazy 3D chunk of the shell: the one CanvasHost, the menu backdrop when the route wants it,
 * and the content screens register with `useShellScene`. Reports load progress and WebGL
 * failure to `sceneStore` (the DOM shows the painted fallback / loading / no-WebGL screens).
 */
type BackdropModule = { default: ComponentType };
const backdropModules = import.meta.glob<BackdropModule>('../../scene/backdrops/MenuBackdrop.tsx');
const loadMenuBackdrop = Object.values(backdropModules)[0];

const MenuBackdrop = loadMenuBackdrop ? lazy(loadMenuBackdrop) : null;

function ProgressReporter() {
  useEffect(() => {
    const manager = DefaultLoadingManager;
    const prev = { onStart: manager.onStart, onProgress: manager.onProgress, onLoad: manager.onLoad, onError: manager.onError };
    manager.onStart = (url, loaded, total) => {
      useSceneStore.setState({ progress: total > 0 ? loaded / total : 0 });
      prev.onStart?.(url, loaded, total);
    };
    manager.onProgress = (url, loaded, total) => {
      useSceneStore.setState({ progress: total > 0 ? loaded / total : null });
      prev.onProgress?.(url, loaded, total);
    };
    manager.onLoad = () => {
      useSceneStore.setState({ progress: null });
      prev.onLoad?.();
    };
    manager.onError = (url) => {
      log.warn('scene', `failed to load ${url}`);
      prev.onError?.(url);
    };
    return () => {
      Object.assign(manager, prev);
    };
  }, []);
  return null;
}

function Ready() {
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => useSceneStore.setState({ status: 'ready' })));
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}

class GlBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    log.error('scene', 'the 3D view failed', error, info.componentStack);
    useSceneStore.setState({ status: 'unavailable', error: error.message, progress: null });
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface SceneCanvasProps {
  /** Show the menu backdrop when no screen content is registered. */
  backdrop: boolean;
}

export default function SceneCanvas({ backdrop }: SceneCanvasProps) {
  const content = useSceneStore((s) => s.content);
  const show = content ?? (backdrop && MenuBackdrop ? <MenuBackdrop /> : null);
  return (
    <GlBoundary>
      <CanvasHost lostFallback="Restoring graphics…">
        <ProgressReporter />
        <Suspense fallback={null}>
          {show}
          <Ready />
        </Suspense>
      </CanvasHost>
    </GlBoundary>
  );
}
