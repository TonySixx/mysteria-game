import { useEffect } from 'react';
import { VOICE_LINE_SECONDS } from '../../audio/match/sounds';
import { cardEffects, heroPowerEffects } from '../../vfx/catalog/cardEffects';
import { effectTiming } from '../../vfx/registry';
import type { EffectLookup } from '../director/effectLookup';
import { MatchController, type MatchControllerOptions, type VisibilitySource } from '../MatchController';

/**
 * The VFX lookup for the app: effect timings from the VFX registry and per-card / hero-power
 * effect ids from the catalogue. Plain `match/` never imports either (ARCHITECTURE §2.1 rule 3);
 * this folder builds the lookup and injects it.
 */
export const APP_EFFECTS: EffectLookup = {
  timing: effectTiming,
  card: cardEffects,
  heroPower: heroPowerEffects,
  // Intro voice lengths: the second hero speaks after the first line ends.
  voiceSeconds: (heroImage) => VOICE_LINE_SECONDS[heroImage],
};

/** The document's visibility (hidden tab → the match skips ahead when it comes back, review L7). */
export const DOCUMENT_VISIBILITY: VisibilitySource | undefined =
  typeof document === 'undefined'
    ? undefined
    : {
        subscribe(listener) {
          const onChange = () => listener(document.visibilityState === 'visible');
          document.addEventListener('visibilitychange', onChange);
          return () => document.removeEventListener('visibilitychange', onChange);
        },
      };

/**
 * Creates the match controller for the app: VFX lookup and page visibility injected. Creating it
 * has no side effects beyond listening to the connection, so it may be built in a `useState`
 * initialiser; hold it with `useMatchController`.
 */
export function createMatchController(opts: Omit<MatchControllerOptions, 'effects'>): MatchController {
  return new MatchController({ visibility: DOCUMENT_VISIBILITY, ...opts, effects: APP_EFFECTS });
}

/**
 * Keeps a controller running while the component is mounted and disposes it after the real
 * unmount. StrictMode-safe: its unmount/remount of effects does not end the match (`retain` /
 * `release`). Use instead of calling `dispose()` in an effect cleanup.
 */
export function useMatchController(controller: MatchController): void {
  useEffect(() => {
    controller.retain();
    return () => controller.release();
  }, [controller]);
}
