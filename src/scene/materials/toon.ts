/**
 * Toon look for code-made meshes (style bible §1.4). Thin wrappers over the Arcane material
 * (arcaneMaterial.ts) and the clip-space outline (outline.ts), kept for the 3D packages that
 * build materials in code. GLB models get their look from material slots instead
 * (`materialForSlot`, `applySlotMaterials`, `useModel`).
 *
 * Lighting comes from the shared stage uniforms (`<StageLights>`), NOT from three.js lights:
 * adding lights to a scene changes nothing for these materials.
 */
import { DataTexture, NearestFilter, RedFormat, type ColorRepresentation, type MeshToonMaterial, type ShaderMaterial, type Texture } from 'three';
import { createArcaneMaterial } from './arcaneMaterial';
import { createOutlineMaterial as createClipOutline, OUTLINE_THICKNESS } from './outline';

let gradient: DataTexture | null = null;

/** Shared 3-band ramp texture (legacy; the Arcane material computes its bands in the shader). */
export function toonGradient(): DataTexture {
  if (gradient) return gradient;
  const data = new Uint8Array([70, 160, 255]);
  gradient = new DataTexture(data, data.length, 1, RedFormat);
  gradient.minFilter = NearestFilter;
  gradient.magFilter = NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export interface ToonOptions {
  color?: ColorRepresentation;
  map?: Texture | null;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
  /** Fresnel rim colour (owner colour on tokens). Null = no rim. */
  rim?: ColorRepresentation | null;
  rimStrength?: number;
}

/**
 * Stylised toon material: 3-band palette ramp, emissive, optional rim. `userData.rimColor`
 * (`{ value: Color }`) can be changed live.
 */
export function createToonMaterial(opts: ToonOptions = {}): MeshToonMaterial {
  const hasRim = opts.rim !== null && opts.rim !== undefined;
  const material = createArcaneMaterial({
    name: 'toon',
    family: 'surface',
    albedo: opts.color ?? '#FFFFFF',
    map: opts.map ?? null,
    emissive: opts.emissive ?? '#000000',
    glow: opts.emissiveIntensity ?? 1,
    ownerRim: hasRim ? (opts.rimStrength ?? 0.6) : 0,
    rimColor: hasRim ? (opts.rim ?? undefined) : undefined,
    stageRim: 0.6,
  });
  material.userData.rimColor = material.userData.arcane.uRimColor;
  return material;
}

/**
 * Inverted-hull outline: back faces pushed along the normals by a near-constant 1.5–2.5 px
 * (clip space). Shared per (colour, thickness): do not mutate. The hull geometry needs one
 * normal per position (`smoothNormalsGeometry`) or it opens at hard edges.
 */
export function createOutlineMaterial(color: ColorRepresentation = '#1A1240', thickness = OUTLINE_THICKNESS): ShaderMaterial {
  return createClipOutline(color, thickness);
}
