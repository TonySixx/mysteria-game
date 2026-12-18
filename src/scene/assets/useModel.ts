import { useGLTF } from '@react-three/drei';
import { getModel } from './modelRegistry';

/**
 * Loads a registered GLB (suspends while loading; wrap in <Suspense>). Draco is OFF: drei's
 * default decoder path is a Google CDN, which 2.0 must never contact; meshopt is bundled.
 */
export function useModel(id: string) {
  const def = getModel(id);
  if (!def) throw new Error(`Unknown model "${id}" (register it in src/scene/assets/sets/)`);
  return useGLTF(def.url, false, true);
}

/** Starts loading models before they are rendered (match loading screen). */
export function preloadModels(ids: string[]): void {
  for (const id of ids) {
    const def = getModel(id);
    if (def) useGLTF.preload(def.url, false, true);
  }
}
