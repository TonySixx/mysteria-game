import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { QualitySetting, QualityTier } from '../quality/tiers';

/**
 * Player settings, persisted in localStorage under `mysteria.settings.v1` (listed in the
 * privacy policy, LEGAL-NOTES C11). Bump the key's version and add a `migrate` when the
 * shape changes incompatibly.
 */
export interface Settings {
  volume: { master: number; music: number; sfx: number; voice: number; ui: number };
  muted: boolean;
  quality: QualitySetting;
  /** Tier auto mode settled on for this device after runtime step-downs. */
  autoTierFloor: QualityTier | null;
  /** 'system' follows prefers-reduced-motion. */
  reducedMotion: 'system' | 'on' | 'off';
  /** Colour-blind safe palette for owner colours and valid/invalid highlights. */
  colorBlind: boolean;
  /** Animation speed multiplier (1 = normal). */
  animationSpeed: 1 | 1.5 | 2;
  showCombatLog: boolean;
}

export const SETTINGS_STORAGE_KEY = 'mysteria.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  volume: { master: 0.8, music: 0.5, sfx: 0.9, voice: 0.9, ui: 0.7 },
  muted: false,
  quality: 'auto',
  autoTierFloor: null,
  reducedMotion: 'system',
  colorBlind: false,
  animationSpeed: 1,
  showCombatLog: true,
};

interface SettingsActions {
  update: (patch: Partial<Settings>) => void;
  setVolume: (bus: keyof Settings['volume'], value: number) => void;
  reset: () => void;
}

export const useSettings = create<Settings & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set(patch),
      setVolume: (bus, value) => set((s) => ({ volume: { ...s.volume, [bus]: Math.min(1, Math.max(0, value)) } })),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): Settings => ({
        volume: state.volume,
        muted: state.muted,
        quality: state.quality,
        autoTierFloor: state.autoTierFloor,
        reducedMotion: state.reducedMotion,
        colorBlind: state.colorBlind,
        animationSpeed: state.animationSpeed,
        showCombatLog: state.showCombatLog,
      }),
    },
  ),
);

/** Resolves 'system' against the OS preference. */
export function prefersReducedMotion(setting: Settings['reducedMotion']): boolean {
  if (setting !== 'system') return setting === 'on';
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}
