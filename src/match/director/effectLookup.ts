import { log } from '../../core/log';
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
  /**
   * Length in seconds of a hero's intro voice line, by hero image key (audio data, injected by
   * `createMatchController`); undefined = unknown (the fixed intro spacing is used).
   */
  voiceSeconds(heroImage: string): number | undefined;
}

/** Fixed timing for effects when no registry is injected (= `FALLBACK_TIMING` in vfx/registry). */
export const DEFAULT_EFFECT_TIMING: EffectTiming = { impactAt: 0.35, duration: 0.8, hold: 0.6 };

export const PLAIN_EFFECTS: EffectLookup = {
  timing: () => DEFAULT_EFFECT_TIMING,
  card: () => undefined,
  heroPower: () => ({ element: 'arcane' }),
  voiceSeconds: () => undefined,
};

const finiteOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);

/**
 * A timing with every number finite and in order (impactAt ≤ hold ≤ duration). A malformed
 * descriptor (missing duration, NaN impactAt) must never stall the timeline (review L2).
 */
export function sanitiseTiming(id: EffectId, raw: EffectTiming | null | undefined): EffectTiming {
  const t: Partial<EffectTiming> = raw ?? {};
  const duration = finiteOr(t.duration, DEFAULT_EFFECT_TIMING.duration);
  const impactAt = Math.min(finiteOr(t.impactAt, Math.min(DEFAULT_EFFECT_TIMING.impactAt, duration)), duration);
  const hold = Math.min(Math.max(finiteOr(t.hold, Math.min(DEFAULT_EFFECT_TIMING.hold, duration)), impactAt), duration);
  if (raw && duration === raw.duration && impactAt === raw.impactAt && hold === raw.hold) return raw;
  log.warnOnce('match', `timing:${id}`, `effect "${id}" has a malformed timing; clamped`, raw);
  return { ...DEFAULT_EFFECT_TIMING, ...raw, duration, impactAt, hold };
}

/** Fills the parts of a lookup that were not injected with the plain defaults; timings are sanitised. */
export function effectLookup(partial: Partial<EffectLookup> = {}): EffectLookup {
  const timing = partial.timing;
  return {
    timing: timing ? (id) => sanitiseTiming(id, timing(id)) : PLAIN_EFFECTS.timing,
    card: partial.card ?? PLAIN_EFFECTS.card,
    heroPower: partial.heroPower ?? PLAIN_EFFECTS.heroPower,
    voiceSeconds: partial.voiceSeconds ?? PLAIN_EFFECTS.voiceSeconds,
  };
}
