import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * State shared between the DOM shell and the ONE canvas (lazy 3D chunk):
 * - `content`: 3D content a screen renders into the shared canvas (`useShellScene`);
 * - `status`: whether WebGL works here ('unavailable' after context creation failed);
 * - `progress`: load progress of the content being readied (0..1, never goes back), null when
 *   nothing is being readied;
 * - `readyOwner`: the owner whose content has rendered its first complete frame (everything it
 *   asked for loaded and compiled, `ReadyGate`); `whenSceneReady(owner)` waits for it.
 */
export type SceneStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

interface SceneState {
  content: ReactNode | null;
  owner: string | null;
  status: SceneStatus;
  /** 0..1 (monotonic per content), null when nothing is being readied. */
  progress: number | null;
  /** Owner (or 'backdrop') whose content is ready: first frame rendered with all its assets. */
  readyOwner: string | null;
  error: string | null;
}

export const useSceneStore = create<SceneState>()(() => ({ content: null, owner: null, status: 'idle', progress: null, readyOwner: null, error: null }));

/**
 * Resolves once `owner`'s content in the shell canvas has rendered its first complete frame
 * (e.g. the match controller holds the opening until `whenSceneReady('match.game')`).
 */
export function whenSceneReady(owner: string): Promise<void> {
  if (useSceneStore.getState().readyOwner === owner) return Promise.resolve();
  return new Promise((resolve) => {
    const off = useSceneStore.subscribe((s) => {
      if (s.readyOwner !== owner) return;
      off();
      resolve();
    });
  });
}

/**
 * Renders `content` inside the app's single canvas while the calling screen is mounted
 * (route backdrop 'scene'). Pass a memoised element; the canvas chunk loads on demand.
 *
 *   const scene = useMemo(() => <PackOpeningScene pack={pack} />, [pack]);
 *   useShellScene('store.open', scene);
 */
export function useShellScene(owner: string, content: ReactNode | null): void {
  useEffect(() => {
    useSceneStore.setState({ content, owner });
    return () => {
      if (useSceneStore.getState().owner === owner) useSceneStore.setState({ content: null, owner: null });
    };
  }, [owner, content]);
}

/** True when this browser can create a WebGL context (cheap probe, cached). */
let webglProbe: boolean | null = null;
export function canUseWebGL(): boolean {
  if (webglProbe !== null) return webglProbe;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    webglProbe = Boolean(gl);
    (gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglProbe = false;
  }
  return webglProbe;
}
