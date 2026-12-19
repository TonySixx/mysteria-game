import { describe, expect, it } from 'vitest';
import { CARD_BACK_CATALOGUE, DEFAULT_CARD_BACK, lookupCardBackSlug, resolveCardBackSlug } from './catalog';
import { shaderSetup } from './cardBackMaterial';
import { getCardBack, listCardBacks } from './registry';
import type { CardBackDef, CardBackRarity } from './types';

/** The rows of `card_backs` (migration 20261219_a30_before-2.0_card-backs.sql): the contract. */
const DB_ROWS: [number, string, string, CardBackRarity][] = [
  [1, 'sanctum-seal', 'Sanctum Seal', 'common'],
  [2, 'moonstone-ward', 'Moonstone Ward', 'common'],
  [3, 'frostglass-lattice', 'Frostglass Lattice', 'common'],
  [4, 'ember-sigil', 'Ember Sigil', 'common'],
  [5, 'ley-line-conduit', 'Ley-Line Conduit', 'rare'],
  [6, 'astral-astrolabe', 'Astral Astrolabe', 'rare'],
  [7, 'amethyst-eclipse', 'Amethyst Eclipse', 'epic'],
  [8, 'phoenix-pyre', 'Phoenix Pyre', 'epic'],
  [9, 'crown-of-the-sanctum', 'Crown of the Sanctum', 'legendary'],
];

const byRarity = (rarity: CardBackRarity): CardBackDef[] => listCardBacks().filter((d) => d.rarity === rarity);

describe('card-back catalogue and registry', () => {
  it('mirrors the backend catalogue exactly (ids, slugs, names, rarities, order)', () => {
    expect(CARD_BACK_CATALOGUE.map((e) => [e.id, e.slug, e.name, e.rarity])).toEqual(DB_ROWS);
    expect(listCardBacks().map((d) => [d.id, d.slug, d.name, d.rarity])).toEqual(DB_ROWS);
  });

  it('registers a design with both albedo sizes for every slug', () => {
    for (const def of listCardBacks()) {
      expect(def.textures.albedo[512]).toBeTruthy();
      expect(def.textures.albedo[1024]).toBeTruthy();
      expect(def.textures.albedo[512]).not.toEqual(def.textures.albedo[1024]);
    }
  });

  it('resolves slugs, ids, backend objects and aliases; unknown refs fall back to the default', () => {
    expect(DEFAULT_CARD_BACK).toBe('sanctum-seal');
    expect(getCardBack('phoenix-pyre').slug).toBe('phoenix-pyre');
    expect(getCardBack(9).slug).toBe('crown-of-the-sanctum');
    expect(getCardBack('7').slug).toBe('amethyst-eclipse');
    expect(getCardBack({ id: 5, slug: 'ley-line-conduit' }).slug).toBe('ley-line-conduit');
    expect(getCardBack({ id: 6 }).slug).toBe('astral-astrolabe');
    expect(getCardBack({ slug: 'ember-sigil' }).slug).toBe('ember-sigil');
    expect(getCardBack('classic').slug).toBe('sanctum-seal');
    expect(getCardBack('default').slug).toBe('sanctum-seal');
    expect(lookupCardBackSlug('no-such-back')).toBeNull();
    expect(resolveCardBackSlug('no-such-back')).toBe('sanctum-seal');
    expect(getCardBack(null).slug).toBe('sanctum-seal');
    expect(getCardBack(undefined).slug).toBe('sanctum-seal');
    expect(getCardBack(42).slug).toBe('sanctum-seal');
  });
});

describe('rarity escalation', () => {
  it('keeps commons static (albedo only, no mask, no shader features)', () => {
    for (const def of byRarity('common')) {
      expect(def.animated, def.slug).toBe(false);
      expect(def.textures.mask, def.slug).toBeUndefined();
      expect(shaderSetup(def, 'full').features, def.slug).toEqual([]);
    }
  });

  it('gives rares an animated emissive sigil (pulse) and nothing from the epic tier', () => {
    for (const def of byRarity('rare')) {
      const f = shaderSetup(def, 'full').features;
      expect(def.animated, def.slug).toBe(true);
      expect(f, def.slug).toContain('PULSE');
      expect(f.some((x) => x === 'WAVE' || x === 'SWEEP'), def.slug).toBe(true);
      for (const x of ['FIELD', 'MOTES', 'FOIL', 'RIM']) expect(f, def.slug).not.toContain(x);
    }
  });

  it('gives epics energy flow, a parallax deep field and drifting motes, but no foil or aura', () => {
    for (const def of byRarity('epic')) {
      const f = shaderSetup(def, 'full').features;
      for (const x of ['PULSE', 'FLOW', 'FIELD', 'MOTES']) expect(f, def.slug).toContain(x);
      expect(f, def.slug).not.toContain('FOIL');
      expect(def.look.aura, def.slug).toBeUndefined();
    }
  });

  it('gives the legendary everything: foil, glowing rim, aura on top of the epic layers', () => {
    const [def] = byRarity('legendary');
    const f = shaderSetup(def, 'full').features;
    for (const x of ['PULSE', 'FLOW', 'FIELD', 'MOTES', 'FOIL', 'RIM', 'GLINT']) expect(f).toContain(x);
    expect(def.look.aura).toBeDefined();
  });

  it('feature count never drops from one rarity to the next', () => {
    const order: CardBackRarity[] = ['common', 'rare', 'epic', 'legendary'];
    const min = order.map((r) => Math.min(...byRarity(r).map((d) => shaderSetup(d, 'full').features.length)));
    const max = order.map((r) => Math.max(...byRarity(r).map((d) => shaderSetup(d, 'full').features.length)));
    for (let i = 1; i < order.length; i++) expect(min[i]).toBeGreaterThan(max[i - 1] - 1);
  });

  it('renders the low tier as the static painting (no defines, no mask)', () => {
    for (const def of listCardBacks()) expect(shaderSetup(def, 'low')).toEqual({ defines: {}, features: [] });
  });

  it('keeps the view-angle effects but the same feature set in still mode', () => {
    for (const def of listCardBacks()) expect(shaderSetup(def, 'still')).toEqual(shaderSetup(def, 'full'));
  });
});
