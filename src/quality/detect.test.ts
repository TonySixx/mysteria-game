import { describe, expect, it } from 'vitest';
import { detectTier } from './detect';
import { TIER_SETTINGS, lowerTier } from './tiers';

describe('quality detection', () => {
  it('desktop with a discrete GPU is high', () => {
    expect(detectTier({ touch: false, minScreenSide: 1080, devicePixelRatio: 1, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' })).toBe('high');
  });
  it('unknown desktop is medium, software rendering is low', () => {
    expect(detectTier({ touch: false, minScreenSide: 1080, devicePixelRatio: 1 })).toBe('medium');
    expect(detectTier({ touch: false, minScreenSide: 1080, devicePixelRatio: 1, gpu: 'Google SwiftShader' })).toBe('low');
  });
  it('phones start low unless clearly strong', () => {
    expect(detectTier({ touch: true, minScreenSide: 390, devicePixelRatio: 3, memoryGB: 4, cores: 8, gpu: 'Mali-G57' })).toBe('low');
    expect(detectTier({ touch: true, minScreenSide: 390, devicePixelRatio: 3, memoryGB: 8, cores: 8, gpu: 'Apple GPU' })).toBe('medium');
  });
  it('save-data always wins', () => {
    expect(detectTier({ touch: false, minScreenSide: 1440, devicePixelRatio: 2, gpu: 'Apple M2', saveData: true })).toBe('low');
  });
  it('tiers step down and budgets shrink monotonically', () => {
    expect(lowerTier('high')).toBe('medium');
    expect(lowerTier('low')).toBeNull();
    expect(TIER_SETTINGS.low.particleBudget).toBeLessThan(TIER_SETTINGS.medium.particleBudget);
    expect(TIER_SETTINGS.medium.particleBudget).toBeLessThan(TIER_SETTINGS.high.particleBudget);
  });
});
