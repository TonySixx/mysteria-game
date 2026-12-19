/**
 * The Arcane material: `MeshToonMaterial` (so maps, vertex colours, alpha test, fog, instancing,
 * skinning keep working) with its lighting replaced by the stylised model of the style bible:
 * a 3-band ramp whose bands are palette colours (hue-shifted shadows), painted metal streaks,
 * faceted gems/crystals with fake refraction, flowing ley-lines, pulsing emissive, an owner
 * rim and the teal/magenta stage rims. Lighting comes from the shared STAGE uniforms, not from
 * three.js lights. Every family is one shader variant (a `#define`), so the whole board compiles
 * to a handful of programs.
 */
import { Color, DoubleSide, FrontSide, MeshToonMaterial, type ColorRepresentation, type Texture } from 'three';
import type { Side } from '../../domain/types';
import { ratio, RAMPS, type Ramp } from './palette';
import arcaneFragment from './shaders/arcane_fragment.glsl?raw';
import arcaneParsFragment from './shaders/arcane_pars_fragment.glsl?raw';
import arcaneParsVertex from './shaders/arcane_pars_vertex.glsl?raw';
import arcaneVertex from './shaders/arcane_vertex.glsl?raw';
import { STAGE } from './stage';

export type ArcaneFamily = 'surface' | 'metal' | 'gem' | 'crystal' | 'emissive' | 'ley' | 'glass' | 'holo';

export interface ArcaneOptions {
  family?: ArcaneFamily;
  /** Band colours; the mid colour is the albedo (multiplied by `map` and vertex colours). */
  ramp?: Ramp;
  /** Overrides the albedo (e.g. `#ffffff` when a painted texture is the albedo). */
  albedo?: ColorRepresentation;
  map?: Texture | null;
  /** Geometry has COLOR_0 (multiplies the albedo). */
  vertexColors?: boolean;
  /** Geometry has COLOR_1 (emissive mask, red channel). */
  emissiveMask?: boolean;
  emissive?: ColorRepresentation;
  emissiveMap?: Texture | null;
  /** Emissive / core / ley brightness (1 = default for the family; ≥ ~1.3 blooms). */
  glow?: number;
  /** Emissive pulse depth 0..1. */
  pulse?: number;
  /** Pulse / flow / sparkle speed multiplier. */
  speed?: number;
  /** Metal highlight size 0..1 (0.06 = small streak). */
  shine?: number;
  /** Highlight colour × strength (metals). */
  spec?: ColorRepresentation;
  specStrength?: number;
  /** Gem/crystal core colour and fresnel edge colour. */
  core?: ColorRepresentation;
  edge?: ColorRepresentation;
  /** Owner of the object: rim colour + Self/Opponent tints. */
  side?: Side | null;
  /** Owner rim strength (0 = none). */
  ownerRim?: number;
  /** Multiplier of the stage rims (environment 1, pieces lower). */
  stageRim?: number;
  /** Emissive takes the owner's colour (M_Emissive_Self / _Opponent). */
  sideTint?: boolean;
  /** Ley-lines: pulses per UV unit. */
  density?: number;
  /** dotNL thresholds of the shadow→mid and mid→lit band edges. */
  bandEdges?: [number, number];
  flatShading?: boolean;
  transparent?: boolean;
  opacity?: number;
  doubleSided?: boolean;
  alphaTest?: number;
  depthWrite?: boolean;
  name?: string;
}

/** Per-material uniforms, kept on `material.userData.arcane` for live tweaking (gallery). */
export interface ArcaneUniforms {
  uTintShadow: { value: Color };
  uTintLit: { value: Color };
  uBandEdges: { value: { x: number; y: number } };
  uOwner: { value: number };
  uOwnerRim: { value: number };
  uStageRimMat: { value: number };
  uShine: { value: number };
  uSpec: { value: Color };
  uCore: { value: Color };
  uEdge: { value: Color };
  uGlow: { value: number };
  uPulse: { value: number };
  uSpeed: { value: number };
  uDensity: { value: number };
}

const FAMILY_DEFINE: Record<ArcaneFamily, string | null> = {
  surface: null,
  metal: 'ARCANE_METAL',
  gem: 'ARCANE_GEM',
  crystal: 'ARCANE_CRYSTAL',
  emissive: null,
  ley: 'ARCANE_LEY',
  glass: 'ARCANE_GLASS',
  holo: 'ARCANE_HOLO',
};

/** Default band edges: faces turned away from the key are shadow, up-facing tops are lit. */
export const DEFAULT_BAND_EDGES: [number, number] = [0.02, 0.5];

const sideIndex = (side: Side | null | undefined) => (side === 'self' ? 0 : side === 'opponent' ? 1 : -1);

/** Patches a MeshToonMaterial's shader. Shared function so all Arcane materials share programs. */
function patchShader(shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, uniforms: ArcaneUniforms) {
  Object.assign(shader.uniforms, STAGE, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${arcaneParsVertex}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${arcaneVertex}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${arcaneParsFragment}`)
    .replace('#include <lights_toon_fragment>', '')
    .replace('#include <lights_fragment_begin>', '')
    .replace('#include <lights_fragment_maps>', '')
    .replace('#include <lights_fragment_end>', '')
    .replace('#include <aomap_fragment>', '')
    .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', arcaneFragment);
}

export function isArcaneMaterial(material: unknown): material is MeshToonMaterial & { userData: { arcane: ArcaneUniforms } } {
  return material instanceof MeshToonMaterial && Boolean((material.userData as { arcane?: unknown }).arcane);
}

export function createArcaneMaterial(opts: ArcaneOptions = {}): MeshToonMaterial {
  const family = opts.family ?? 'surface';
  const ramp = opts.ramp ?? RAMPS.toon;
  const material = new MeshToonMaterial({
    name: opts.name ?? `arcane:${family}`,
    color: opts.albedo ?? ramp.mid,
    map: opts.map ?? null,
    vertexColors: opts.vertexColors ?? false,
    emissive: opts.emissive ?? 0x000000,
    emissiveMap: opts.emissiveMap ?? null,
    transparent: opts.transparent ?? family === 'glass',
    opacity: opts.opacity ?? 1,
    side: opts.doubleSided ? DoubleSide : FrontSide,
    alphaTest: opts.alphaTest ?? 0,
  });
  // MeshToonMaterial has no typed `flatShading`, but WebGLPrograms honours it on any material
  // (FLAT_SHADED → normal_fragment_begin uses screen-space derivatives): faceted gems.
  (material as MeshToonMaterial & { flatShading?: boolean }).flatShading = opts.flatShading ?? (family === 'gem' || family === 'crystal');
  if (opts.depthWrite !== undefined) material.depthWrite = opts.depthWrite;
  else if (family === 'glass') material.depthWrite = false;

  const uniforms: ArcaneUniforms = {
    uTintShadow: { value: ratio(ramp.shadow, ramp.mid) },
    uTintLit: { value: ratio(ramp.lit, ramp.mid) },
    uBandEdges: { value: { x: (opts.bandEdges ?? DEFAULT_BAND_EDGES)[0], y: (opts.bandEdges ?? DEFAULT_BAND_EDGES)[1] } },
    uOwner: { value: sideIndex(opts.side) },
    uOwnerRim: { value: opts.ownerRim ?? 0 },
    uStageRimMat: { value: opts.stageRim ?? 1 },
    uShine: { value: opts.shine ?? 0.08 },
    uSpec: { value: new Color(opts.spec ?? ramp.lit).multiplyScalar(opts.specStrength ?? 0.6) },
    uCore: { value: new Color(opts.core ?? ramp.mid) },
    uEdge: { value: new Color(opts.edge ?? ramp.lit) },
    uGlow: { value: opts.glow ?? 1 },
    uPulse: { value: opts.pulse ?? 0 },
    uSpeed: { value: opts.speed ?? 1 },
    uDensity: { value: opts.density ?? 3 },
  };
  material.userData.arcane = uniforms;
  material.userData.family = family;

  const defines: Record<string, string> = {};
  const familyDefine = FAMILY_DEFINE[family];
  if (familyDefine) defines[familyDefine] = '';
  if (opts.emissiveMask) defines.ARCANE_EMISSIVE_MASK = '';
  if (opts.sideTint) defines.ARCANE_SIDE_TINT = '';
  material.defines = defines;

  material.onBeforeCompile = (shader) => patchShader(shader, uniforms);
  material.customProgramCacheKey = () => `arcane-v1:${Object.keys(defines).sort().join(',')}`;
  return material;
}
