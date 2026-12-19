/**
 * Quality tiers (ARCHITECTURE.md §8). Every visual system reads its budget from here instead
 * of checking the device itself. Targets: high/medium = 60 fps on a mid desktop GPU,
 * low = ≥ 30 fps on a mid phone (2021 Android / iPhone 11).
 */
export type QualityTier = 'low' | 'medium' | 'high';
export type QualitySetting = QualityTier | 'auto';

export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];

export interface TierSettings {
  /** Device-pixel-ratio clamp [min, max]. */
  dpr: [number, number];
  /**
   * `msaa`: multisampled WebGL context, no composer (low). `smaa`: composer with SMAA (the
   * context is created without MSAA). Fixed when the canvas is created.
   */
  antialias: 'none' | 'smaa' | 'msaa';
  bloom: boolean;
  /** Bloom mip levels / intensity budget. */
  bloomLevels: number;
  vignette: boolean;
  /** Inverted-hull outlines on tokens/cards/heroes. */
  outlines: boolean;
  /** Live particles across all emitters. */
  particleBudget: number;
  /** Simultaneous effect instances (projectiles, bursts…). */
  maxEffects: number;
  /** Art texture size on board/hand (px). Inspect uses `inspectArtSize`. */
  artSize: 512 | 1024;
  inspectArtSize: 512 | 1024;
  /** GPU memory budget for card-art textures (MB, estimated). */
  artBudgetMB: number;
  /** Card videos (legendary summons, inspect). 0 = never. */
  maxVideos: number;
  screenShake: boolean;
  /** Ambient environment animation (banners, motes, water). */
  ambientFx: boolean;
  /** Environment model LOD suffix to load. */
  environmentLod: 'lod0' | 'lod1';
}

export const TIER_SETTINGS: Record<QualityTier, TierSettings> = {
  low: {
    dpr: [1, 1.5],
    antialias: 'msaa',
    bloom: false,
    bloomLevels: 0,
    vignette: false,
    outlines: true,
    particleBudget: 1500,
    maxEffects: 8,
    artSize: 512,
    inspectArtSize: 512,
    artBudgetMB: 32,
    maxVideos: 0,
    screenShake: true,
    ambientFx: false,
    environmentLod: 'lod1',
  },
  medium: {
    dpr: [1, 1.5],
    antialias: 'smaa',
    bloom: true,
    bloomLevels: 4,
    vignette: true,
    outlines: true,
    particleBudget: 4000,
    maxEffects: 16,
    artSize: 512,
    inspectArtSize: 1024,
    artBudgetMB: 48,
    maxVideos: 1,
    screenShake: true,
    ambientFx: true,
    environmentLod: 'lod1',
  },
  high: {
    dpr: [1, 2],
    antialias: 'smaa',
    bloom: true,
    bloomLevels: 6,
    vignette: true,
    outlines: true,
    particleBudget: 10000,
    maxEffects: 32,
    artSize: 512,
    inspectArtSize: 1024,
    artBudgetMB: 64,
    maxVideos: 2,
    screenShake: true,
    ambientFx: true,
    environmentLod: 'lod0',
  },
};

export function lowerTier(tier: QualityTier): QualityTier | null {
  return tier === 'high' ? 'medium' : tier === 'medium' ? 'low' : null;
}
