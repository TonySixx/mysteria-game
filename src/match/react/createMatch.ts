import { cardEffects, heroPowerEffects } from '../../vfx/catalog/cardEffects';
import { effectTiming } from '../../vfx/registry';
import type { EffectLookup } from '../director/effectLookup';
import { MatchController, type MatchControllerOptions } from '../MatchController';

/**
 * The VFX lookup for the app: effect timings from the VFX registry and per-card / hero-power
 * effect ids from the catalogue. Plain `match/` never imports either (ARCHITECTURE §2.1 rule 3);
 * this folder builds the lookup and injects it.
 */
export const APP_EFFECTS: EffectLookup = { timing: effectTiming, card: cardEffects, heroPower: heroPowerEffects };

/** Creates the match controller for the app with the VFX lookup injected. */
export function createMatchController(opts: Omit<MatchControllerOptions, 'effects'>): MatchController {
  return new MatchController({ ...opts, effects: APP_EFFECTS });
}
