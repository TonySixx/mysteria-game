import { create } from 'zustand';
import { useSettings } from '../settings/settingsStore';
import { detectTier, readDeviceInfo } from './detect';
import { QUALITY_TIERS, TIER_SETTINGS, lowerTier, type QualityTier, type TierSettings } from './tiers';

interface QualityState {
  /** Tier in effect right now. */
  tier: QualityTier;
  settings: TierSettings;
  /** Detected once per session. */
  detected: QualityTier | null;
  /** Re-evaluate from the persisted setting (call after settings change). */
  refresh: () => void;
  /** Runtime monitor saw sustained frame drops (auto mode only). Returns false at the floor. */
  stepDown: () => boolean;
}

function minTier(a: QualityTier, b: QualityTier | null): QualityTier {
  if (!b) return a;
  return QUALITY_TIERS.indexOf(a) <= QUALITY_TIERS.indexOf(b) ? a : b;
}

export const useQuality = create<QualityState>()((set, get) => ({
  tier: 'medium',
  settings: TIER_SETTINGS.medium,
  detected: null,
  refresh: () => {
    const { quality, autoTierFloor } = useSettings.getState();
    let detected = get().detected;
    if (quality === 'auto' && !detected) detected = typeof window === 'undefined' ? 'medium' : detectTier(readDeviceInfo());
    const tier = quality === 'auto' ? minTier(detected ?? 'medium', autoTierFloor) : quality;
    set({ tier, settings: TIER_SETTINGS[tier], detected });
  },
  stepDown: () => {
    if (useSettings.getState().quality !== 'auto') return false;
    const next = lowerTier(get().tier);
    if (!next) return false;
    useSettings.getState().update({ autoTierFloor: next });
    set({ tier: next, settings: TIER_SETTINGS[next] });
    return true;
  },
}));
