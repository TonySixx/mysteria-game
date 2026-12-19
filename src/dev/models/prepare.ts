/**
 * Viewer materials for a loaded GLB. `gltf` keeps what the file says (useful to check the
 * exported colours and vertex colours); `toon` approximates the runtime slot look with the
 * public toon factory: palette colours for `detail`/`ignored` slots, Blender colour/texture for
 * `albedo` slots, emissive gems/crystals/accents, unlit card art. The definitive in-game look is
 * WP-RENDER's slot material set; switch this module to `applySlotMaterials` once it exists.
 *
 * Outline hulls (`__outline` nodes) always get a clip-space outline: each vertex is pushed
 * along its projected normal by a constant pixel width - the same contract as the runtime pass
 * (docs/ASSETS.md §9), so cracks from split normals would show here too.
 */
import {
  AdditiveBlending,
  BackSide,
  Color,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  Vector2,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three';
import type { Rarity, Side } from '../../domain/types';
import { rarityColor, rarityRamp, sideColor } from '../../scene/materials/palette';
import { createToonMaterial } from '../../scene/materials/toon';
import { SLOT_COLOR_HEX, SLOT_SPECS, slotColor, slotOf, type SlotName } from '../../scene/materials/slots';
import { OUTLINE_SUFFIX, type MaterialMode } from './inspect';

/**
 * Palette used by the toon preview for slots whose colour does not come from Blender. `M_Frame`
 * and `M_Gem_Rarity` follow the rarity control, the rim of lit surfaces the side control
 * (interim: `scene/materials/palette.ts` until WP-RENDER's applySlotMaterials replaces this).
 */
const PALETTE: Partial<Record<SlotName, string>> = {
  M_Gold: '#E8B64A',
  M_Silver: '#C8D0E0',
  M_Metal: '#3A4566',
  M_Holo: '#B9F3FF',
  M_Gem_Attack: '#FFAA2B',
  M_Gem_Health: '#E2324E',
  M_Gem_Mana: '#57D4FF',
  M_Gem_Rarity: '#A64DFF',
  M_Ley_Self: SLOT_COLOR_HEX.Self,
  M_Ley_Opponent: SLOT_COLOR_HEX.Opponent,
  M_Glass: '#BFE9FF',
  M_CardBack: '#3B2F6E',
};

/** Shared by every outline material; the stage writes the drawing-buffer size each frame. */
export const outlineResolution = { value: new Vector2(1920, 1080) };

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
  art: Texture | null;
  outlineWidthPx: number;
  /** Rarity recolouring of `M_Frame` / `M_Gem_Rarity`; null/omitted = the neutral gold frame. */
  rarity?: Rarity | null;
  /** Owner colour of the rim light on lit surfaces (default self). */
  side?: Side;
}

const asArray = (m: Material | Material[]): Material[] => (Array.isArray(m) ? m : [m]);

function slotHex(slot: SlotName | null, opts: PrepareOptions): string | undefined {
  if (slot === 'M_Frame') return rarityRamp(opts.rarity ?? null).mid;
  if (slot === 'M_Gem_Rarity') return rarityColor(opts.rarity ?? null);
  const named = slot ? slotColor(slot) : null;
  return (named ? SLOT_COLOR_HEX[named] : null) ?? (slot ? PALETTE[slot] : undefined);
}

function toonFor(source: Material, hasVertexColors: boolean, opts: PrepareOptions): Material {
  const art = opts.art;
  const ownerRim = sideColor(opts.side ?? 'self');
  const name = source.name;
  const slot = slotOf(name);
  const std = source as Partial<MeshStandardMaterial>;
  const spec = slot ? SLOT_SPECS[slot] : null;
  const family = spec?.family ?? 'surface';
  const map = spec?.map === 'ignored' ? null : (std.map ?? null);
  const blenderColor = std.color ? std.color.clone() : new Color('#808080');
  const extras = (source.userData ?? {}) as { intensity?: number };
  const intensity = Math.min(4, extras.intensity ?? 1);
  const paletteHex = slotHex(slot, opts);
  const color = spec?.map === 'albedo' || !paletteHex ? blenderColor : new Color(paletteHex);
  let out: Material;
  switch (family) {
    case 'art':
      out = new MeshBasicMaterial({
        map: art,
        color: art ? 0xffffff : 0x6a6390,
        toneMapped: false,
      });
      break;
    case 'unlit':
    case 'cardBack':
      out = new MeshBasicMaterial({
        color,
        map,
        vertexColors: hasVertexColors,
      });
      break;
    case 'glow':
      out = new MeshBasicMaterial({
        color,
        map,
        transparent: true,
        opacity: 0.6,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      break;
    case 'shadow':
      out = new MeshBasicMaterial({
        color: '#120F2E',
        map,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      break;
    case 'glass':
      out = new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
      break;
    case 'gem':
    case 'crystal':
      out = createToonMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.35 * intensity,
        rim: '#ffffff',
        rimStrength: 0.7,
      });
      break;
    case 'emissive':
    case 'ley':
      out = createToonMaterial({
        color,
        map,
        emissive: color,
        emissiveIntensity: 0.9 * intensity,
        rim: null,
      });
      break;
    case 'metal':
      out = createToonMaterial({
        color,
        map,
        rim: ownerRim,
        rimStrength: 0.45,
      });
      break;
    default:
      out = createToonMaterial({
        color,
        map,
        rim: ownerRim,
        rimStrength: 0.3,
      });
  }
  if ('vertexColors' in out && family !== 'art' && family !== 'gem' && family !== 'crystal') out.vertexColors = hasVertexColors;
  out.side = source.side;
  out.name = name;
  return out;
}

/**
 * Clones `scene` and gives it viewer materials. The clone shares geometry with the cached GLB;
 * only materials are new (call `disposePrepared` when done).
 */
export function prepareModel(scene: Object3D, opts: PrepareOptions): Object3D {
  const root = scene.clone(true);
  const cache = new Map<Material, Material>();
  const partSlots = new Map<string, SlotName | null>();
  root.traverse((obj) => {
    if (obj instanceof Mesh && !obj.name.endsWith(OUTLINE_SUFFIX)) partSlots.set(obj.name, slotOf(asArray(obj.material)[0]?.name));
  });
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (obj.name.endsWith(OUTLINE_SUFFIX)) {
      const slot = partSlots.get(obj.name.slice(0, -OUTLINE_SUFFIX.length)) ?? null;
      obj.material = createClipOutlineMaterial(slot ? SLOT_SPECS[slot].outline : '#1A1240', opts.outlineWidthPx);
      obj.userData.outlineHull = true;
      obj.renderOrder = 30;
      return;
    }
    const hasVertexColors = obj.geometry.getAttribute('color') !== undefined;
    const next = asArray(obj.material).map((m) => {
      if (opts.mode === 'gltf') {
        m.userData.gltfName = m.name;
        return m;
      }
      let prepared = cache.get(m);
      if (!prepared) {
        prepared = toonFor(m, hasVertexColors, opts);
        prepared.userData.gltfName = m.name;
        cache.set(m, prepared);
      }
      return prepared;
    });
    obj.material = Array.isArray(obj.material) ? next : next[0];
  });
  root.userData.viewerMaterials = [...cache.values()];
  return root;
}

export function disposePrepared(root: Object3D): void {
  const owned = (root.userData.viewerMaterials as Material[] | undefined) ?? [];
  for (const m of owned) m.dispose();
  root.traverse((obj) => {
    if (obj instanceof Mesh && obj.userData.outlineHull === true) asArray(obj.material).forEach((m) => m.dispose());
  });
}

/** Applies the viewer toggles without rebuilding materials. */
export function applyToggles(root: Object3D, toggles: { outlines: boolean; wireframe: boolean }): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (obj.userData.outlineHull === true) {
      obj.visible = toggles.outlines && !toggles.wireframe; // a filled hull would hide the wireframe
      return;
    }
    for (const m of asArray(obj.material)) {
      if ('wireframe' in m) (m as MeshBasicMaterial).wireframe = toggles.wireframe;
    }
  });
}
