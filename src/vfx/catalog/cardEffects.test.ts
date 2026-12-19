import { describe, expect, it } from 'vitest';
import { ELEMENTS } from '../../domain/types';
import { getEffect, listEffects } from '../registry';
import { CARD_EFFECT_LOOKUP, cardEffects, castEffectFor, catalogNames, catalogRows, heroPowerEffects } from './cardEffects';

const ids = new Set(listEffects().map((e) => e.id));

/** PARITY §3.4 (154 collectible cards) + §3.3 tokens. */
const PARITY_LEGENDARIES = [
  'Cursed Imp', 'Divine Squire', 'Mystic Chronicler', 'Spirit Guardian', 'Zoxus', 'Blood Cultist', 'Silence Assassin', 'Arcane Berserker',
  'Phoenix', 'Elendralis', 'Wise Oracle', 'Chaos Lord', 'Fire Dragon', 'Mana Leech', 'Twilight Guardian', 'Ancient Protector',
  'Freezing Dragon', 'Time Weaver', 'Legion Commander', 'Sacred Dragon', 'Ancient Colossus', 'Radiant Protector', 'Mind Theft', 'Soul Exchange',
];

describe('card catalogue', () => {
  const rows = catalogRows();

  it('lists all 154 collectible cards and the tokens', () => {
    expect(rows.filter((r) => r.rarity !== 'token')).toHaveLength(154);
    for (const token of ['The Coin', 'Hand of Fate', 'Fate Token', 'Spirit', 'Phoenix Hatchling', 'Duck', 'Recruit', 'Ambusher']) expect(cardEffects(token), token).toBeDefined();
  });

  it('matches the PARITY totals by type and rarity', () => {
    const collectible = rows.filter((r) => r.rarity !== 'token');
    expect(collectible.filter((r) => r.kind === 'unit')).toHaveLength(116);
    expect(collectible.filter((r) => r.kind === 'spell')).toHaveLength(32);
    expect(collectible.filter((r) => r.kind === 'secret')).toHaveLength(6);
    expect(collectible.filter((r) => r.rarity === 'legendary').map((r) => r.name).sort()).toEqual([...PARITY_LEGENDARIES].sort());
    expect(collectible.filter((r) => r.rarity === 'epic')).toHaveLength(50);
  });

  it('every referenced effect id is registered', () => {
    for (const name of catalogNames()) {
      const fx = cardEffects(name)!;
      for (const id of [fx.cast, fx.summon, fx.attackImpact, fx.death]) if (id) expect(ids.has(id), `${name}: ${id}`).toBe(true);
    }
    for (let hero = 1; hero <= 6; hero += 1) {
      const fx = heroPowerEffects(hero);
      if (fx.cast) expect(ids.has(fx.cast), `hero ${hero}: ${fx.cast}`).toBe(true);
    }
  });

  it('every card resolves to an effect for every moment (own or element default)', () => {
    for (const name of catalogNames()) {
      const fx = cardEffects(name)!;
      expect(ELEMENTS).toContain(fx.element);
      expect(getEffect(castEffectFor(name)), name).toBeDefined();
      expect(getEffect(`impact.${fx.element}`)).toBeDefined();
      expect(getEffect(`cast.${fx.element}`)).toBeDefined();
    }
    // An unknown card still resolves through the fallback element.
    expect(getEffect(castEffectFor('No Such Card'))).toBeDefined();
  });

  it('every legendary and epic unit has its own summon, attack and death entries', () => {
    for (const r of rows) {
      if (r.kind !== 'unit' || (r.rarity !== 'legendary' && r.rarity !== 'epic')) continue;
      expect(r.effects.summon, `${r.name} summon`).toBeDefined();
      expect(r.effects.attackImpact, `${r.name} attack`).toBeDefined();
      expect(r.effects.death, `${r.name} death`).toBeDefined();
    }
  });

  it('random-by-design effects carry the dice signature, chosen ones do not (TARGETING §6.3)', () => {
    for (const name of ['Frost Overseer', 'Frost Spirit', 'Ice Revenant', 'Twilight Guardian', 'Spirit Guardian', 'Magic Arrows']) {
      const fx = cardEffects(name)!;
      expect(fx.targeting, name).toBe('random');
      const effect = getEffect(fx.cast!)!;
      expect(effect.layers.some((l) => l.kind === 'burst' && l.particles === 'hexShards'), `${name} dice`).toBe(true);
    }
    for (const name of ['Fireball', 'Frostbolt', 'Death Touch', 'Water Elemental', 'Frost Warden', 'Lightning Bolt']) {
      const fx = cardEffects(name)!;
      expect(fx.targeting, name).toBe('chosen');
      const effect = getEffect(fx.cast!)!;
      expect(effect.layers.some((l) => l.kind === 'burst' && l.particles === 'hexShards'), `${name} no dice`).toBe(false);
    }
  });

  it('hero powers: all six are mapped, unknown ids default to arcane', () => {
    expect([1, 2, 3, 4, 5, 6].map((id) => heroPowerEffects(id).element)).toEqual(['fire', 'holy', 'arcane', 'physical', 'physical', 'frost']);
    expect(heroPowerEffects(99).element).toBe('arcane');
  });

  it('exposes the lookup the director injects', () => {
    expect(CARD_EFFECT_LOOKUP.card('Fireball')?.cast).toBe('spell.fireball');
    expect(CARD_EFFECT_LOOKUP.heroPower(1).cast).toBe('power.fireblast');
  });
});
