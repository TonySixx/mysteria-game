import { useEffect } from 'react';
import { audio, type SoundId } from '../audio';
import { useQuality } from '../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../settings/settingsStore';
import { setUiSoundPlayer, UI_SOUNDS } from '../ui/sound';

// Compile-time check: every UI sound id is a real WP-AUDIO sound id.
const UI_SOUND_IDS: readonly SoundId[] = Object.values(UI_SOUNDS);

/**
 * Applies player settings to the document and the services the `ui` layer cannot import:
 * `html[data-motion]` (reduced motion → `--motion-scale: 0`), `html[data-colorblind]`,
 * `--anim-speed`, the quality tier, and the UI sound player.
 */
export function useApplySettings(): void {
  const reducedMotion = useSettings((s) => s.reducedMotion);
  const colorBlind = useSettings((s) => s.colorBlind);
  const animationSpeed = useSettings((s) => s.animationSpeed);
  const quality = useSettings((s) => s.quality);
  const autoTierFloor = useSettings((s) => s.autoTierFloor);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (prefersReducedMotion(reducedMotion)) root.dataset.motion = 'reduce';
      else delete root.dataset.motion;
    };
    apply();
    if (reducedMotion !== 'system' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    query.addEventListener?.('change', apply);
    return () => query.removeEventListener?.('change', apply);
  }, [reducedMotion]);

  useEffect(() => {
    const root = document.documentElement;
    if (colorBlind) root.dataset.colorblind = '1';
    else delete root.dataset.colorblind;
  }, [colorBlind]);

  useEffect(() => {
    document.documentElement.style.setProperty('--anim-speed', String(animationSpeed));
  }, [animationSpeed]);

  // Same wiring as scene/canvas/useQualitySync, so the tier (and the detection the settings
  // screen shows) follows the settings even while no canvas is mounted.
  useEffect(() => {
    useQuality.getState().refresh({ quality, autoTierFloor });
  }, [quality, autoTierFloor]);

  useEffect(() => {
    const known = new Set<string>(UI_SOUND_IDS);
    setUiSoundPlayer((id) => {
      if (known.has(id)) audio().play(id as SoundId);
    });
    return () => setUiSoundPlayer(null);
  }, []);
}
