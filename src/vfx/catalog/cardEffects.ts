import type { Element } from '../../domain/types';
import type { EffectId } from '../types';

/**
 * Which effect a card uses for each of its moments. Keyed by the card NAME from the DB
 * (names are unique and stable; ids differ between environments).
 *
 * Owned by WP-VFX-CONTENT. Anything not listed falls back to the element's generic effects,
 * so every card already animates; entries here make it special. Element per card follows
 * PARITY §3.4.1 (suggested element index).
 */
export interface CardEffects {
  element: Element;
  /** Spell / hero power / battlecry main effect (projectile, beam, nova…). */
  cast?: EffectId;
  /** Extra effect when the unit lands (legendaries get `unit.summon.legendary` automatically). */
  summon?: EffectId;
  /** Unit's attack impact. */
  attackImpact?: EffectId;
  /** Death effect override. */
  death?: EffectId;
}

const CARD_EFFECTS: Readonly<Record<string, CardEffects>> = {
  Fireball: { element: 'fire', cast: 'spell.fireball' },
  Hellfire: { element: 'fire' },
  'Lightning Bolt': { element: 'lightning' },
  Frostbolt: { element: 'frost' },
  'Holy Strike': { element: 'holy' },
  'Death Touch': { element: 'shadow' },
  'Fire Elemental': { element: 'fire' },
  'Shadow Assassin': { element: 'shadow' },
  'Lava Golem': { element: 'fire' },
};

/** Hero powers keyed by hero id (PARITY §3.5). */
const HERO_POWER_EFFECTS: Readonly<Record<number, CardEffects>> = {
  1: { element: 'fire' },
  2: { element: 'holy', cast: 'heal.generic' },
  3: { element: 'arcane' },
  4: { element: 'physical' },
  5: { element: 'physical' },
  6: { element: 'frost', cast: 'keyword.freeze' },
};

export function cardEffects(name: string): CardEffects | undefined {
  return CARD_EFFECTS[name];
}

export function heroPowerEffects(heroId: number): CardEffects {
  return HERO_POWER_EFFECTS[heroId] ?? { element: 'arcane' };
}

/** Main targeted effect of a card: explicit entry, else the element's generic projectile. */
export function castEffectFor(name: string, fallbackElement: Element = 'arcane'): EffectId {
  const entry = CARD_EFFECTS[name];
  return entry?.cast ?? `projectile.${entry?.element ?? fallbackElement}`;
}
