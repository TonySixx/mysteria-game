/** Mixer buses; each has a persisted volume in settings. */
export type Bus = 'music' | 'sfx' | 'voice' | 'ui';

/**
 * One logical sound (`domain.action[.variant]`, e.g. `fx.fire.impact`, `ui.click`,
 * `hero.mage.intro`). Several `variants` are picked at random without immediate repeats.
 */
export interface SoundDef {
  id: string;
  bus: Bus;
  /** URLs of interchangeable variations (each may list fallbacks separated by `|`). */
  variants: string[];
  volume?: number;
  /** ± random playback-rate spread (0.05 = ±5 %). */
  pitchJitter?: number;
  loop?: boolean;
  /** Minimum ms between two plays (stops machine-gun stacking during catch-up). */
  cooldownMs?: number;
  /** Duck other buses while playing (voice lines, legendary stingers). */
  duck?: { buses: Bus[]; to: number };
  /** Load before the first match instead of on first use. */
  preload?: boolean;
}
