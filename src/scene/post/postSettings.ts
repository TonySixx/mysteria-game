import { useQuality } from '../../quality/qualityStore';

/**
 * Bloom numbers (medium/high). Only HDR emissive passes the threshold: authored emissive is 1.5–4,
 * lit surfaces and card art stay ≤ 1. Mipmap blur, levels per tier (`bloomLevels`: 4 medium,
 * 6 high).
 */
export const BLOOM = {
  threshold: 1.0,
  smoothing: 0.2,
  intensity: 0.6,
  radius: 0.45,
} as const;

/** Vignette strength of the grade pass (medium/high; 0 = off). */
export const VIGNETTE = 0.2;

/** Is screen-space bloom running (medium/high)? Content shows its own glow cards when it is not. */
export function useBloomActive(): boolean {
  return useQuality((s) => s.settings.bloom);
}
