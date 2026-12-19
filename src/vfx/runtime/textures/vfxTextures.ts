import { log } from '../../../core/log';
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from 'three';
import spritesUrl from '../../../assets/textures/vfx/sprites.png';
import spritesLowUrl from '../../../assets/textures/vfx/sprites-low.png';
import noiseUrl from '../../../assets/textures/vfx/noise.png';
import rampsUrl from '../../../assets/textures/vfx/ramps.png';
import { ATLAS, RAMP, RAMP_ROWS, type RampName, type SpriteName, SPRITE } from './atlasLayout';

/**
 * Shared VFX textures (one set per page; three re-uploads them after a context restore).
 * Loaded once, lazily, from self-hosted files in `src/assets/textures/vfx/`.
 */
export interface VfxTextures {
  /** Sprite atlas: R coverage, G heat, B shade (data, no colour space). */
  sprites: Texture;
  /** Tileable noise: R fbm, G worley, B fbm #2, A ridged. */
  noise: Texture;
  /** Toon ramps, one row per `RAMP` entry (sRGB colours). */
  ramps: Texture;
}

let shared: VfxTextures | null = null;
let sharedLow = false;

/** Lazily loads the textures. `low` picks the half-resolution atlas (low tier). */
/** Load error handler: VFX would render empty without a word otherwise. */
const failed = (name: string) => (error: unknown) => log.warn('vfx', `texture ${name} failed to load`, error);

export function vfxTextures(low = false): VfxTextures {
  if (shared && sharedLow === low) return shared;
  const loader = new TextureLoader();
  const sprites = loader.load(low ? spritesLowUrl : spritesUrl, undefined, undefined, failed('sprites'));
  sprites.colorSpace = NoColorSpace;
  sprites.minFilter = LinearMipmapLinearFilter;
  sprites.magFilter = LinearFilter;
  sprites.anisotropy = 4;
  if (shared) {
    shared.sprites.dispose();
    shared = { ...shared, sprites };
    sharedLow = low;
    return shared;
  }
  const noise = loader.load(noiseUrl, undefined, undefined, failed('noise'));
  noise.colorSpace = NoColorSpace;
  noise.wrapS = RepeatWrapping;
  noise.wrapT = RepeatWrapping;
  noise.minFilter = LinearMipmapLinearFilter;
  const ramps = loader.load(rampsUrl, undefined, undefined, failed('ramps'));
  ramps.colorSpace = SRGBColorSpace;
  ramps.minFilter = LinearFilter;
  ramps.magFilter = LinearFilter;
  ramps.generateMipmaps = false;
  shared = { sprites, noise, ramps };
  sharedLow = low;
  return shared;
}

/** Ramp row index for a ramp name. */
export function rampRow(name: RampName): number {
  return RAMP[name];
}

/** V coordinate of the centre of a ramp row (texture rows are flipped by the loader). */
export function rampV(row: number): number {
  return 1 - (row + 0.5) / RAMP_ROWS;
}

export function spriteCell(name: SpriteName): number {
  return SPRITE[name];
}

export const ATLAS_GRID = [ATLAS.columns, ATLAS.rows] as const;
