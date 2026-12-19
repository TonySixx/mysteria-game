import { addAfterEffect, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { WebGLRenderTarget, type Group } from 'three';
import { log } from '../../core/log';
import { useQuality } from '../../quality/qualityStore';
import { ReadyTasksContext, trackLoadActivity, type ReadyTasks } from './readyTasks';

export interface ReadyGateProps {
  /** Which content this is (the shell scene owner); marks and `onReady` carry it. */
  id: string;
  /** The first frame was rendered with everything the content asked for loaded and compiled. */
  onReady: (id: string, ms: number) => void;
  /** Show the content anyway after this long: a stuck request must not hold a match forever. */
  timeoutMs?: number;
  children: ReactNode;
}

/**
 * Hides its content until it is complete, then reveals it in one frame and reports `ready`:
 *
 * 1. loading: nothing in flight (`trackLoadActivity`) and no pending `useReadyTask` for two
 *    rendered frames in a row (a frame lets newly mounted parts start their requests);
 * 2. compiling: `compileAsync` on the whole scene with the content made visible for the call
 *    only, so no frame stalls on a synchronous shader compile. With the post-processing composer
 *    the scene renders into an offscreen target, whose program variants differ from the
 *    canvas's (linear output, no tone mapping), so a target is bound for the compile;
 * 3. reveal: the content is shown; the frame after that is `ready`
 *    (`performance` marks `mysteria:scene-content|loaded|compiled|ready`, detail = id).
 *
 * The shell's loader covers the canvas meanwhile (sceneStore `progress` / `readyOwner`).
 */
export function ReadyGate({ id, onReady, timeoutMs = 20000, children }: ReadyGateProps) {
  const group = useRef<Group>(null);
  const get = useThree((s) => s.get);
  const pendingTasks = useRef(0);
  const tasks = useMemo<ReadyTasks>(
    () => ({
      add: (task, label) => {
        pendingTasks.current += 1;
        void task
          .catch((error: unknown) => log.warn('scene', `ready task "${label}" failed`, error))
          .finally(() => {
            pendingTasks.current -= 1;
          });
      },
    }),
    [],
  );
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });

  useEffect(() => {
    const activity = trackLoadActivity();
    const t0 = performance.now();
    performance.mark('mysteria:scene-content', { detail: id });
    const root = group.current;
    if (root) root.visible = false;
    let phase: 'loading' | 'compiling' | 'reveal' | 'done' = 'loading';
    let quiet = 0;
    const reveal = () => {
      if (root) root.visible = true;
      phase = 'reveal';
    };
    const timer = window.setTimeout(() => {
      if (phase !== 'loading' && phase !== 'compiling') return;
      log.warn('scene', `${id}: not ready after ${timeoutMs} ms (${activity.pending} loads, ${pendingTasks.current} tasks pending), showing it anyway`);
      reveal();
    }, timeoutMs);

    const off = addAfterEffect(() => {
      if (phase === 'loading') {
        quiet = activity.pending === 0 && pendingTasks.current === 0 ? quiet + 1 : 0;
        if (quiet < 2) return;
        phase = 'compiling';
        performance.mark('mysteria:scene-loaded', { detail: id });
        const { gl, scene, camera } = get();
        let compiled: Promise<unknown>;
        const previousTarget = gl.getRenderTarget();
        const offscreen = useQuality.getState().settings.bloom ? new WebGLRenderTarget(1, 1) : null;
        if (root) root.visible = true;
        try {
          if (offscreen) gl.setRenderTarget(offscreen);
          compiled = gl.compileAsync(scene, camera);
        } catch (error) {
          compiled = Promise.reject(error);
        } finally {
          if (offscreen) gl.setRenderTarget(previousTarget);
          if (root) root.visible = false;
        }
        void compiled.finally(() => offscreen?.dispose());
        void compiled
          .catch((error: unknown) => log.warn('scene', 'shader prewarm failed', error))
          .then(() => {
            if (phase !== 'compiling') return;
            performance.mark('mysteria:scene-compiled', { detail: id });
            reveal();
          });
        return;
      }
      if (phase === 'reveal') {
        // This frame was rendered with the content visible.
        phase = 'done';
        window.clearTimeout(timer);
        performance.mark('mysteria:scene-ready', { detail: id });
        readyRef.current(id, performance.now() - t0);
      }
    });
    return () => {
      off();
      window.clearTimeout(timer);
      if (root) root.visible = true;
    };
  }, [id, get, timeoutMs]);

  return (
    <ReadyTasksContext.Provider value={tasks}>
      <group ref={group}>{children}</group>
    </ReadyTasksContext.Provider>
  );
}
