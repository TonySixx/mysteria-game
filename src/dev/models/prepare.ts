/**
 * Viewer materials for a loaded GLB.
 *
 * - `toon` (the runtime look): WP-RENDER's `applySlotMaterials` on a private clone, exactly what
 *   `useModel` / `prepareModelInstance` do in the game: Arcane slot materials (shared, cached),
 *   per-instance art materials, the constant-width outline on `__outline` hulls (it reads
 *   `STAGE.uResolution`, which `<StageLights>` writes; `CanvasHost` mounts it). Side and rarity
 *   recolour the owner rim and `M_Gem_Rarity` (`M_Frame` stays gold by decision).
 * - `gltf`: the materials as exported (to check Blender colours and vertex colours); hulls get
 *   the viewer's own clip-space outline below (same contract, docs/ASSETS.md §9).
 *
 * The original glTF material names are kept on each mesh (`userData.gltfMaterials`) so the panel
 * can report slots whatever the runtime material is called.
 */
import { BackSide, Color, Mesh, ShaderMaterial, type Material, type MeshBasicMaterial, type Object3D, type Texture } from 'three';
import type { Rarity, Side } from '../../domain/types';
import { setArtFocus, setArtTexture, type ArtFocus, type ArtShape } from '../../scene/materials/artMaterial';
import { applySlotMaterials, type PreparedParts } from '../../scene/materials/slotMaterials';
import { SLOT_SPECS, slotOf, type SlotName } from '../../scene/materials/slots';
import { STAGE } from '../../scene/materials/stage';
import { OUTLINE_SUFFIX, type MaterialMode } from './inspect';

/** Drawing-buffer size for the viewer outline: the stage uniform `<StageLights>` keeps current. */
export const outlineResolution = STAGE.uResolution;

export function createClipOutlineMaterial(color: string, widthPx: number): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    uniforms: {
      uColor: { value: new Color(color) },
      uWidth: { value: widthPx },
      uResolution: outlineResolution,
    },
    vertexShader: /* glsl */ `
      uniform float uWidth;
      uniform vec2 uResolution;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec3 nView = normalize(normalMatrix * normal);
        vec2 dir = (projectionMatrix * vec4(nView, 0.0)).xy;
        float len = length(dir);
        if (len > 1e-5) clip.xy += (dir / len) * (uWidth * 2.0 / uResolution) * clip.w;
        gl_Position = clip;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }`,
  });
}

export interface PrepareOptions {
  mode: MaterialMode;
  /** Texture for `M_Art` windows (null = the art material's placeholder colour). */
  art: Texture | null;
  /** Viewer outline width in `gltf` mode (the runtime outline has its own per-tier width). */
  outlineWidthPx: number;
  /** Rarity of `M_Gem_Rarity` (and rarity-driven slots); null/omitted = none. */
  rarity?: Rarity | null;
  /** Owner rim colour; null/omitted = neutral. */
  side?: Side | null;
  /** Mask of the art window: circle (token, hero, power), roundRect (card). Default circle. */
  artShape?: ArtShape;
  /** Focal point / zoom of the art in the window (`getCardArtFocus`). */
  artFocus?: ArtFocus | null;
}

const asArray = (m: Material | Material[]): Material[] => (Array.isArray(m) ? m : [m]);

function rememberGltfMaterials(root: Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh) obj.userData.gltfMaterials = asArray(obj.material).map((m) => m.name);
  });
}

/**
 * Clones `scene` (geometry shared with the cached GLB) and gives it viewer materials. Call
 * `disposePrepared` when done; it disposes only what this clone owns.
 */
export function prepareModel(scene: Object3D, opts: PrepareOptions): Object3D {
  const root = scene.clone(true);
  rememberGltfMaterials(root);
  if (opts.mode === 'gltf') {
    const partSlots = new Map<string, SlotName | null>();
    root.traverse((obj) => {
      if (obj instanceof Mesh && !obj.name.endsWith(OUTLINE_SUFFIX)) partSlots.set(obj.name, slotOf(asArray(obj.material)[0]?.name));
    });
    const owned: Material[] = [];
    root.traverse((obj) => {
      if (!(obj instanceof Mesh) || !obj.name.endsWith(OUTLINE_SUFFIX)) return;
      const slot = partSlots.get(obj.name.slice(0, -OUTLINE_SUFFIX.length)) ?? null;
      obj.material = createClipOutlineMaterial(slot ? SLOT_SPECS[slot].outline : '#1A1240', opts.outlineWidthPx);
      owned.push(obj.material);
      obj.userData.outlineHull = true;
      obj.renderOrder = 30;
    });
    root.userData.viewerOwned = owned;
    return root;
  }
  const parts: PreparedParts = applySlotMaterials(root, {
    side: opts.side ?? null,
    rarity: opts.rarity ?? null,
    artShape: opts.artShape,
    outlines: true,
  });
  for (const mesh of parts.art) {
    setArtTexture(mesh.material, opts.art);
    setArtFocus(mesh.material, opts.artFocus ?? null);
  }
  for (const hull of parts.hulls) hull.userData.outlineHull = true;
  // Slot and outline materials are shared caches of the renderer: only the art materials are ours.
  root.userData.viewerOwned = parts.art.map((mesh) => mesh.material);
  root.userData.viewerParts = parts;
  return root;
}

export function disposePrepared(root: Object3D): void {
  for (const m of (root.userData.viewerOwned as Material[] | undefined) ?? []) m.dispose();
}

/**
 * Applies the viewer toggles without rebuilding materials. Wireframe is set on the (shared)
 * slot materials too; the viewer always writes the current state, so it never sticks.
 */
export function applyToggles(root: Object3D, toggles: { outlines: boolean; wireframe: boolean }): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (obj.userData.outlineHull === true || obj.name.endsWith(OUTLINE_SUFFIX)) {
      obj.visible = toggles.outlines && !toggles.wireframe; // a filled hull would hide the wireframe
      return;
    }
    for (const m of asArray(obj.material)) {
      if ('wireframe' in m) (m as MeshBasicMaterial).wireframe = toggles.wireframe;
    }
  });
}
