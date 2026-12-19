/**
 * Soft light cards and blob shadows (no real-time shadows, ARCHITECTURE §6.2).
 *
 * - `createGlowMaterial`: additive halo / light-shaft card. Colour × intensity may exceed 1, so on
 *   medium/high it feeds the bloom; on `low` (no post) the card itself IS the glow (the cheap
 *   bloom stand-in, style bible §1.6).
 * - `createShadowMaterial`: soft blob shadow darkening toward Void Indigo.
 * Both default to a procedural radial falloff texture (no file, no fetch).
 */
import { AdditiveBlending, Color, DataTexture, DoubleSide, LinearFilter, MeshBasicMaterial, type ColorRepresentation, type Texture } from 'three';
import { COLORS } from '../../ui/tokens';

let radial: DataTexture | null = null;

/** 64×64 white texture whose alpha falls off smoothly from the centre (shared, never disposed). */
export function radialTexture(): DataTexture {
  if (radial) return radial;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = (1 - r) * (1 - r) * (3 - 2 * (1 - r)) * (r < 1 ? 1 : 0); // smooth falloff
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
  }
  radial = new DataTexture(data, size, size);
  radial.magFilter = LinearFilter;
  radial.minFilter = LinearFilter;
  radial.generateMipmaps = false;
  radial.needsUpdate = true;
  return radial;
}

export interface GlowOptions {
  /** Brightness multiplier (≥ 1.3 blooms on medium/high). */
  intensity?: number;
  opacity?: number;
  map?: Texture | null;
}

/** Additive glow card. Not cached: create once per look and share. */
export function createGlowMaterial(color: ColorRepresentation = '#FFFFFF', opts: GlowOptions = {}): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    name: 'glow',
    color: new Color(color).multiplyScalar(opts.intensity ?? 1.5),
    map: opts.map ?? radialTexture(),
    transparent: true,
    opacity: opts.opacity ?? 1,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  material.userData.glow = true;
  return material;
}

/** Blob shadow decal (lies on the table under a piece). */
export function createShadowMaterial(opts: { map?: Texture | null; opacity?: number; color?: ColorRepresentation } = {}): MeshBasicMaterial {
  return new MeshBasicMaterial({
    name: 'shadow',
    color: opts.color ?? COLORS.voidIndigo,
    map: opts.map ?? radialTexture(),
    transparent: true,
    opacity: opts.opacity ?? 0.6,
    depthWrite: false,
    toneMapped: false,
  });
}
