import { useThree } from '@react-three/fiber';
import { createContext, useContext, useEffect, useRef } from 'react';
import { DefaultLoadingManager, type Camera, type WebGLRenderer } from 'three';
import { log } from '../../core/log';

/**
 * Scene readiness inputs (ReadyGate.tsx): load activity and the content's own ready tasks.
 *
 * Every three loader that uses the default manager (GLTFLoader via useGLTF, the card-art
 * TextureLoader, embedded GLB images, card-back textures) reports its items to
 * `DefaultLoadingManager`; we count them, so "nothing is loading" means every request the scene
 * has made so far is done.
 */
export interface LoadActivity {
  /** Items in flight. */
  pending: number;
  /** Items started / finished since the page loaded (monotonic; progress is a delta of these). */
  started: number;
  finished: number;
}

const activity: LoadActivity = { pending: 0, started: 0, finished: 0 };
let tracking = false;

/** Starts counting (idempotent) and returns the live counters. */
export function trackLoadActivity(): LoadActivity {
  if (!tracking) {
    tracking = true;
    const manager = DefaultLoadingManager;
    const start = manager.itemStart.bind(manager);
    const end = manager.itemEnd.bind(manager);
    const error = manager.itemError.bind(manager);
    // three's loaders call itemError and then itemEnd on failure, so start/end pair up.
    manager.itemStart = (url: string) => {
      activity.pending += 1;
      activity.started += 1;
      start(url);
    };
    manager.itemError = (url: string) => {
      log.warn('scene', `failed to load ${url}`);
      error(url);
    };
    manager.itemEnd = (url: string) => {
      activity.pending = Math.max(0, activity.pending - 1);
      activity.finished += 1;
      end(url);
    };
  }
  return activity;
}

export interface ReadyTaskContext {
  gl: WebGLRenderer;
  camera: Camera;
}

export interface ReadyTasks {
  add(task: Promise<unknown>, label: string): void;
}

export const ReadyTasksContext = createContext<ReadyTasks | null>(null);

/**
 * Holds the shell scene's `ready` until `run` settles: preloads that must be in before the first
 * frame, shader prewarming (`prewarmCardBacks`, `compileAsync`). Runs once per mount inside the
 * canvas; `run` may resolve to a cleanup (release retained materials) that runs on unmount.
 * Outside a ReadyGate it still runs, it just holds nothing.
 */
export function useReadyTask(label: string, run: (ctx: ReadyTaskContext) => Promise<(() => void) | void>): void {
  const tasks = useContext(ReadyTasksContext);
  const get = useThree((s) => s.get);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | void;
    const { gl, camera } = get();
    const task = runRef
      .current({ gl, camera })
      .then((done) => {
        if (disposed) done?.();
        else cleanup = done;
      })
      .catch((error: unknown) => log.warn('scene', `ready task "${label}" failed`, error));
    tasks?.add(task, label);
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [tasks, get, label]);
}
