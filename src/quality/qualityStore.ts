import { create } from 'zustand';
import { detectTier, readDeviceInfo } from './detect';
import { QUALITY_TIERS, TIER_SETTINGS, lowerTier, type QualitySetting, type QualityTier, type TierSettings } from './tiers';

/**
 * The player's quality preferences (persisted by `settings/settingsStore`). Passed in by the
 * caller so quality/ never imports settings/ (ARCHITECTURE §2.1: no cycle between them);
 * `scene/canvas/useQualitySync` wires the two.
 */
export interface QualityPrefs {
  quality: QualitySetting;
  /** Floor set by the runtime monitor in auto mode (sticky across sessions). */
  autoTierFloor: QualityTier | null;
}

interface QualityState {
  /** Tier in effect right now. */
  tier: QualityTier;
  settings: TierSettings;
  /** Detected once per session. */
  detected: QualityTier | null;
  /** Re-evaluate from the player's preferences (call after they change). */
  refresh: (prefs: QualityPrefs) => void;
  /**
   * Runtime monitor saw sustained frame drops. In auto mode drops one tier and returns the new
   * floor for the caller to persist; returns null when not in auto mode or already at the floor.
   */
  stepDown: (prefs: QualityPrefs) => QualityTier | null;
}

function minTier(a: QualityTier, b: QualityTier | null): QualityTier {
  if (!b) return a;
  return QUALITY_TIERS.indexOf(a) <= QUALITY_TIERS.indexOf(b) ? a : b;
}

let deviceTier: QualityTier | null = null;

/** Device estimate, detected once per session (one throwaway WebGL context). */
export function deviceTierOnce(): QualityTier {
  if (!deviceTier) deviceTier = typeof window === 'undefined' ? 'medium' : detectTier(readDeviceInfo());
  return deviceTier;
}

/** Tier for the given preferences (pure; `detected` is the device estimate). */
export function resolveTier(prefs: QualityPrefs, detected: QualityTier | null): QualityTier {
  return prefs.quality === 'auto' ? minTier(detected ?? 'medium', prefs.autoTierFloor) : prefs.quality;
}

export const useQuality = create<QualityState>()((set, get) => ({
  tier: 'medium',
  settings: TIER_SETTINGS.medium,
  detected: null,
  refresh: (prefs) => {
    const detected = prefs.quality === 'auto' ? deviceTierOnce() : get().detected;
    const tier = resolveTier(prefs, detected);
    if (tier === get().tier && detected === get().detected) return;
    set({ tier, settings: TIER_SETTINGS[tier], detected });
  },
  stepDown: (prefs) => {
    if (prefs.quality !== 'auto') return null;
    const next = lowerTier(get().tier);
    if (!next) return null;
    set({ tier: next, settings: TIER_SETTINGS[next] });
    return next;
  },
}));
