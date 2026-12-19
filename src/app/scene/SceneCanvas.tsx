import { addAfterEffect } from '@react-three/fiber';
import { Component, Suspense, lazy, useEffect, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { log } from '../../core/log';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { ReadyGate } from '../../scene/canvas/ReadyGate';
import { trackLoadActivity } from '../../scene/canvas/readyTasks';
import { useSceneStore } from '../sceneStore';

/**
 * Lazy 3D chunk of the shell: the one CanvasHost, the menu backdrop when the route wants it,
 * and the content screens register with `useShellScene`. Reports load progress, readiness
 * (`ReadyGate`: first complete frame) and WebGL failure to `sceneStore` (the DOM shows the
 * painted fallback / loading / no-WebGL screens).
 */
type BackdropModule = { default: ComponentType };
const backdropModules = import.meta.glob<BackdropModule>('../../scene/backdrops/MenuBackdrop.tsx');
const loadMenuBackdrop = Object.values(backdropModules)[0];

const MenuBackdrop = loadMenuBackdrop ? lazy(loadMenuBackdrop) : null;

/**
 * Loader progress of the content being readied (`gateId`): loads finished / started since that
 * content appeared. Never goes back (requests joining later only slow it down), stays below 1
 * until the gate reports ready, which clears it.
 */
function ProgressReporter({ gateId }: { gateId: string | null }) {
  useEffect(() => {
    if (!gateId) {
      useSceneStore.setState({ progress: null });
      return;
    }
    const activity = trackLoadActivity();
    const base = { started: activity.started, finished: activity.finished };
    let best = 0;
    useSceneStore.setState({ progress: 0, readyOwner: null });
    return addAfterEffect(() => {
      if (useSceneStore.getState().readyOwner === gateId) return;
      const total = activity.started - base.started;
      const done = activity.finished - base.finished;
      const progress = total > 0 ? Math.min(0.95, done / total) : 0;
      if (progress < best + 0.01) return;
      best = progress;
      useSceneStore.setState({ progress });
    });
  }, [gateId]);
  return null;
}

const markReady = (id: string) => useSceneStore.setState({ readyOwner: id, progress: null });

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
  const owner = useSceneStore((s) => s.owner);
  const show = content ?? (backdrop && MenuBackdrop ? <MenuBackdrop /> : null);
  // One gate per shown content: the match, a pack opening, or the menu backdrop.
  const gateId = content ? (owner ?? 'content') : show ? 'backdrop' : null;
  return (
    <GlBoundary>
      <CanvasHost lostFallback="Restoring graphics…">
        <ProgressReporter gateId={gateId} />
        <Suspense fallback={null}>
          {show && gateId && (
            <ReadyGate key={gateId} id={gateId} onReady={markReady}>
              {show}
            </ReadyGate>
          )}
          <Ready />
        </Suspense>
      </CanvasHost>
    </GlBoundary>
  );
}
