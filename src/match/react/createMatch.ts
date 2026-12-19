import { effectTiming } from '../../vfx/registry';
import type { EffectLookup } from '../director/effectLookup';
import { MatchController, type MatchControllerOptions } from '../MatchController';

/**
 * The VFX lookup for the app: effect timings from the VFX registry (plain `match/` never imports
 * it, ARCHITECTURE §2.1 rule 3). Per-card effect ids (`vfx/catalog/cardEffects`) join once this
 * folder may import the catalog; until then cards use their element's generic effects.
 */
export const APP_EFFECTS: Partial<EffectLookup> = { timing: effectTiming };

/** Creates the match controller for the app with the VFX lookup injected. */
export function createMatchController(opts: Omit<MatchControllerOptions, 'effects'>): MatchController {
  return new MatchController({ ...opts, effects: APP_EFFECTS });
}
