import { useEffect } from 'react';
import { deviceTierOnce, resolveTier, useQuality, type QualityPrefs } from '../../quality/qualityStore';
import { TIER_SETTINGS, type TierSettings } from '../../quality/tiers';
import { useSettings } from '../../settings/settingsStore';

function prefs(): QualityPrefs {
  const { quality, autoTierFloor } = useSettings.getState();
  return { quality, autoTierFloor };
}

/** Tier settings the preference (default: the persisted one) resolves to; does not touch the store. */
export function preferredTierSettings(p: QualityPrefs = prefs()): TierSettings {
  return TIER_SETTINGS[resolveTier(p, p.quality === 'auto' ? deviceTierOnce() : null)];
}

/**
 * Runtime step-down (perf monitor): drops one tier in auto mode and persists the floor.
 * Returns false when not in auto mode or already at the lowest tier.
 */
export function stepDownQuality(): boolean {
  const floor = useQuality.getState().stepDown(prefs());
  if (!floor) return false;
  useSettings.getState().update({ autoTierFloor: floor });
  return true;
}

/** Keeps the quality tier in step with the settings (the canvas host mounts it). */
export function useQualitySync(): void {
  const quality = useSettings((s) => s.quality);
  const autoTierFloor = useSettings((s) => s.autoTierFloor);
  useEffect(() => {
    useQuality.getState().refresh({ quality, autoTierFloor });
  }, [quality, autoTierFloor]);
}
