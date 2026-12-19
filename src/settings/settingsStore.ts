import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Player settings, persisted in localStorage under `mysteria.settings.v1` (listed in the
 * privacy policy, LEGAL-NOTES C11). Bump the key's version and add a `migrate` when the
 * shape changes incompatibly.
 */
/**
 * Graphics tiers as stored in settings. Declared here (structurally equal to `quality/tiers`) so
 * settings imports nothing but core (ARCHITECTURE §2.1; the quality store reads settings, not
 * the other way round).
 */
export type SettingsQualityTier = 'low' | 'medium' | 'high';
export type SettingsQuality = 'auto' | SettingsQualityTier;

export interface Settings {
  volume: { master: number; music: number; sfx: number; voice: number; ui: number; ambience: number };
  muted: boolean;
  quality: SettingsQuality;
  /** Tier auto mode settled on for this device after runtime step-downs. */
  autoTierFloor: SettingsQualityTier | null;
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
  volume: { master: 0.8, music: 0.5, sfx: 0.9, voice: 0.9, ui: 0.7, ambience: 0.8 },
  muted: false,
  quality: 'auto',
  autoTierFloor: null,
  reducedMotion: 'system',
  colorBlind: false,
  animationSpeed: 1,
  showCombatLog: true,
};

/**
 * Stored settings over the defaults. `volume` is merged per bus so objects saved before a bus
 * existed (e.g. `ambience`) keep the default for it; unknown or malformed values are dropped.
 */
export function mergePersisted<T extends Settings>(persisted: unknown, current: T): T {
  if (!persisted || typeof persisted !== 'object') return current;
  const stored = persisted as Partial<Settings>;
  const volume = { ...current.volume };
  if (stored.volume && typeof stored.volume === 'object') {
    for (const bus of Object.keys(volume) as Array<keyof Settings['volume']>) {
      const value = (stored.volume as Partial<Settings['volume']>)[bus];
      if (typeof value === 'number' && Number.isFinite(value)) volume[bus] = Math.min(1, Math.max(0, value));
    }
  }
  const known: Partial<Settings> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
    if (key !== 'volume' && key in stored) (known as Record<string, unknown>)[key] = stored[key];
  }
  return { ...current, ...known, volume };
}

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
      merge: mergePersisted,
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
