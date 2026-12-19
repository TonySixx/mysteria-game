import type { Element } from '../../domain/types';
import type { EffectId, EffectTiming } from '../../vfx/types';

/**
 * Which effect a card uses for each of its moments. Same shape as `CardEffects` in
 * `vfx/catalog/cardEffects` (WP-VFX-CONTENT), declared here so plain `match/` never imports the
 * VFX catalog (ARCHITECTURE §2.1 rule 3, §2.2).
 */
export interface CardLook {
  element: Element;
  /** Spell / hero power / battlecry main effect. */
  cast?: EffectId;
  /** Extra effect when the unit lands. */
  summon?: EffectId;
  /** The unit's attack impact. */
  attackImpact?: EffectId;
  /** Death effect override. */
  death?: EffectId;
}

/**
 * Everything the presenters need from the VFX layer: effect timings and the per-card effect ids.
 * Injected into the director (`effects` option); `match/react` builds it from the VFX registry and
 * catalog. Without it every effect has the fixed default timing and cards use their element's
 * generic effects (tests, replay harnesses, plain Node).
 */
export interface EffectLookup {
  timing(id: EffectId): EffectTiming;
  /** Effect ids for a card, keyed by its name; undefined = element defaults. */
  card(name: string): CardLook | undefined;
  /** Effect ids for a hero power by hero id. */
  heroPower(heroId: number): CardLook;
}

/** Fixed timing for effects when no registry is injected (= `FALLBACK_TIMING` in vfx/registry). */
export const DEFAULT_EFFECT_TIMING: EffectTiming = { impactAt: 0.35, duration: 0.8, hold: 0.6 };

export const PLAIN_EFFECTS: EffectLookup = {
  timing: () => DEFAULT_EFFECT_TIMING,
  card: () => undefined,
  heroPower: () => ({ element: 'arcane' }),
};

/** Fills the parts of a lookup that were not injected with the plain defaults. */
export function effectLookup(partial: Partial<EffectLookup> = {}): EffectLookup {
  return {
    timing: partial.timing ?? PLAIN_EFFECTS.timing,
    card: partial.card ?? PLAIN_EFFECTS.card,
    heroPower: partial.heroPower ?? PLAIN_EFFECTS.heroPower,
  };
}
