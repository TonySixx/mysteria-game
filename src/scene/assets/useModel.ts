import { useGLTF } from '@react-three/drei';
import { useEffect, useMemo } from 'react';
import type { AnimationClip, BufferGeometry, Mesh, Object3D } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Rarity, Side } from '../../domain/types';
import { useQuality } from '../../quality/qualityStore';
import type { ArtMaterial, ArtShape } from '../materials/artMaterial';
import { setOutlinesVisible } from '../materials/outline';
import { applySlotMaterials, type PreparedParts } from '../materials/slotMaterials';
import { getModel } from './modelRegistry';

type GLTFResult = ReturnType<typeof useGLTF>;
type LoadedGLTF = Extract<GLTFResult, { scene: Object3D }>;

/** Loads a registered GLB as the file says (suspends; shared, do not mutate). */
export function useModelGltf(id: string): LoadedGLTF {
  const def = getModel(id);
  if (!def) throw new Error(`Unknown model "${id}" (register it in src/scene/assets/sets/)`);
  // No decoders (ARCHITECTURE §9): Draco would fetch from a CDN, meshopt compiles WASM, which
  // the production CSP blocks. GLBs are exported without compression.
  return useGLTF(def.url, false, false) as LoadedGLTF;
}

export interface UseModelOptions {
  /** Owner: owner rim on `M_Frame` and other `ownerRim` slots. */
  side?: Side | null;
  /** Card rarity: recolours `M_Gem_Rarity` (and `M_Frame` with `frameByRarity`). */
  rarity?: Rarity | null;
  /** Recolour the frame by rarity too (off: frames stay gold, as in the reference). */
  frameByRarity?: boolean;
  /** Mask of `M_Art` windows (token/hero: circle, card: roundRect). */
  artShape?: ArtShape;
  artAspect?: number;
  /** Force outlines on/off; default follows the quality tier. */
  outlines?: boolean;
  /** World thickness hint for the outline width (outline.ts). */
  outlineThickness?: number;
}

export interface ModelInstance extends PreparedParts {
  /** This use's own copy of the model: slot materials, outlines, art materials. */
  scene: Object3D;
  animations: AnimationClip[];
  /** The loader's shared result (raw file materials). Never mutate. */
  gltf: LoadedGLTF;
}

/**
 * Prepares a private copy of a loaded GLB scene: clone (skinned meshes supported; geometry is
 * shared), slot materials, outline hulls, per-instance art materials, anchors.
 * Non-React callers dispose with `disposeModelInstance`.
 */
export function prepareModelInstance(gltf: LoadedGLTF, opts: UseModelOptions = {}): ModelInstance {
  const scene = cloneSkinned(gltf.scene);
  const parts = applySlotMaterials(scene, {
    side: opts.side,
    rarity: opts.rarity,
    frameByRarity: opts.frameByRarity,
    artShape: opts.artShape,
    artAspect: opts.artAspect,
    outlines: opts.outlines ?? true,
    outlineThickness: opts.outlineThickness,
  });
  return { ...parts, scene, animations: gltf.animations, gltf };
}

/** Disposes what an instance owns (its art materials). Geometry and slot materials are shared. */
export function disposeModelInstance(instance: ModelInstance): void {
  for (const mesh of instance.art) (mesh as Mesh<BufferGeometry, ArtMaterial>).material.dispose();
}

/**
 * A registered GLB, ready to render (suspends while loading; wrap in <Suspense>):
 * `<primitive object={model.scene} />`, `model.anchors.attackGem`, `model.art[0].material`
 * (`setArtTexture`). Every call returns its own instance (side / rarity specific).
 */
export function useModel(id: string, opts: UseModelOptions = {}): ModelInstance {
  const gltf = useModelGltf(id);
  const tierOutlines = useQuality((s) => s.settings.outlines);
  const { side, rarity, frameByRarity, artShape, artAspect, outlineThickness } = opts;
  const instance = useMemo(
    () => prepareModelInstance(gltf, { side, rarity, frameByRarity, artShape, artAspect, outlineThickness }),
    [gltf, side, rarity, frameByRarity, artShape, artAspect, outlineThickness],
  );
  useEffect(() => () => disposeModelInstance(instance), [instance]);
  const outlines = opts.outlines ?? tierOutlines;
  useEffect(() => setOutlinesVisible(instance.scene, outlines), [instance, outlines]);
  return instance;
}

/** Starts loading models before they are rendered (match loading screen). */
export function preloadModels(ids: string[]): void {
  for (const id of ids) {
    const def = getModel(id);
    if (def) useGLTF.preload(def.url, false, false);
  }
}
