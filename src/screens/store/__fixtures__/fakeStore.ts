/**
 * Fake backend for the store and pack-opening tests and the dev tool (`?v2=1&dev=store`):
 * the real data services over `FakeSupabase` with a scripted `buy_pack` (2.0) or
 * `purchase_card_pack` (1.x) and a gold wallet that the purchases really spend.
 */
import { setServices } from '../../../data';
import { Capabilities } from '../../../data/supabase/capabilities';
import { FakeSupabase, raise, type FakeReply } from '../../../data/supabase/fakeSupabase';
import { createSupabaseServices } from '../../../data/supabase/services';

export interface FakeCardRow {
  id: number;
  name: string;
  mana_cost: number;
  attack: number | null;
  health: number | null;
  effect: string;
  image: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
  type: 'unit' | 'spell' | 'secret';
}

export const PACK_ROWS = [
  { id: 1, name: 'Basic Pack', description: 'Contains 3 cards with at least one rare', price: 100, image: 'basic_pack', rarity_distribution: { common: 60, uncommon: 25, rare: 7, epic: 5, legendary: 3 } },
  { id: 2, name: 'Premium Pack', description: 'Contains 3 cards with at least one epic', price: 300, image: 'premium_pack', rarity_distribution: { common: 0, uncommon: 5, rare: 60, epic: 25, legendary: 10 } },
];

/** Real cards of the game (art keys exist in src/assets/images). */
export const CARDS: Record<string, FakeCardRow> = {
  mercifulProtector: { id: 136, name: 'Merciful Protector', mana_cost: 3, attack: 3, health: 4, effect: 'Divine Shield. When played, restore 5 health to enemy hero', image: 'mercifulProtector', rarity: 'epic', type: 'unit' },
  holyNova: { id: 19, name: 'Holy Nova', mana_cost: 5, attack: null, health: null, effect: 'Deal 2 damage to all enemies and restore 2 health to all friendly characters', image: 'holyNova', rarity: 'rare', type: 'spell' },
  spiritHealer: { id: 24, name: 'Spirit Healer', mana_cost: 5, attack: 4, health: 4, effect: 'When you cast a spell, restore 2 health to your hero', image: 'spiritHealer', rarity: 'rare', type: 'unit' },
  sacredDragon: { id: 100, name: 'Sacred Dragon', mana_cost: 7, attack: 7, health: 7, effect: 'Taunt. Divine Shield', image: 'sacredDragon', rarity: 'legendary', type: 'unit' },
  frostGiant: { id: 40, name: 'Frost Giant', mana_cost: 5, attack: 4, health: 6, effect: 'Freeze a random enemy when played', image: 'frostGiant', rarity: 'rare', type: 'unit' },
  arcaneWisp: { id: 41, name: 'Arcane Wisp', mana_cost: 1, attack: 1, health: 2, effect: '', image: 'arcaneWisp', rarity: 'common', type: 'unit' },
  shieldBearer: { id: 2, name: 'Shield Bearer', mana_cost: 2, attack: 1, health: 7, effect: 'Taunt', image: 'shieldBearer', rarity: 'common', type: 'unit' },
  nimbleSprite: { id: 5, name: 'Nimble Sprite', mana_cost: 1, attack: 1, health: 2, effect: 'Draw a card when played', image: 'nimbleSprite', rarity: 'common', type: 'unit' },
  earthGolem: { id: 4, name: 'Earth Golem', mana_cost: 5, attack: 4, health: 8, effect: 'Taunt', image: 'earthGolem', rarity: 'uncommon', type: 'unit' },
  arcaneIntellect: { id: 10, name: 'Arcane Intellect', mana_cost: 3, attack: null, health: null, effect: 'Draw 2 cards', image: 'arcaneIntellect', rarity: 'rare', type: 'spell' },
  runicWarden: { id: 101, name: 'Runic Warden', mana_cost: 6, attack: 4, health: 5, effect: 'Taunt. Gain +2 health when you cast a spell', image: 'runicWarden', rarity: 'epic', type: 'unit' },
  wisdomSeeker: { id: 103, name: 'Wisdom Seeker', mana_cost: 6, attack: 5, health: 5, effect: 'Draw a card if your hero has full health when played, otherwise gain Taunt', image: 'wisdomSeeker', rarity: 'epic', type: 'unit' },
};

/** Pack contents by scenario name (server order: guaranteed card first). */
export const SCENARIOS: Record<string, string[]> = {
  longName: ['mercifulProtector', 'spiritHealer', 'holyNova'],
  commons: ['shieldBearer', 'nimbleSprite', 'arcaneWisp'],
  rare: ['frostGiant', 'arcaneWisp', 'shieldBearer'],
  epic: ['runicWarden', 'frostGiant', 'arcaneWisp'],
  legendary: ['frostGiant', 'sacredDragon', 'arcaneWisp'],
  twoEpics: ['wisdomSeeker', 'runicWarden', 'earthGolem'],
  spell: ['arcaneIntellect', 'nimbleSprite', 'earthGolem'],
};

export const CARD_BACK_DROP = { id: 8, slug: 'phoenix-pyre', name: 'Phoenix Pyre', rarity: 'epic' };

export interface FakeStoreOptions {
  gold?: number;
  /** Scenario per purchase (cycled). */
  scenarios?: string[];
  /** Card back dropped on these purchase numbers (1-based). */
  backDropOn?: number[];
  /** 2.0 backend (`buy_pack`) or 1.x (`purchase_card_pack`). */
  backend?: '2.0' | '1.x';
  /** Fail these purchase numbers (1-based) with a network error. */
  failOn?: number[];
  /** ms each purchase takes (pending state). */
  latency?: number;
  /** Copies owned before the first purchase. */
  owned?: Record<number, number>;
  packs?: typeof PACK_ROWS | [];
  /** card_packs read fails. */
  packsError?: boolean;
}

export interface FakeStore {
  fake: FakeSupabase;
  /** Purchases the server accepted. */
  purchases: () => number;
  gold: () => number;
  /** RPC attempts (accepted or refused). */
  attempts: () => number;
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createFakeStore(options: FakeStoreOptions = {}): FakeStore {
  let gold = options.gold ?? 1000;
  let purchases = 0;
  let attempts = 0;
  const owned = new Map<number, number>(Object.entries(options.owned ?? {}).map(([k, v]) => [Number(k), v]));
  const scenarios = options.scenarios ?? ['legendary'];
  const packs = options.packs ?? PACK_ROWS;

  async function buy(packId: number): Promise<FakeReply> {
    attempts++;
    if (options.latency) await delay(options.latency);
    const pack = packs.find((p) => p.id === packId);
    if (!pack) return raise('unknown_pack');
    if (options.failOn?.includes(attempts)) return { error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 };
    if (gold < pack.price) return options.backend === '1.x' ? raise('Nedostatek zlata pro nákup balíčku') : raise('not_enough_gold');
    gold -= pack.price;
    purchases++;
    const keys = SCENARIOS[scenarios[(purchases - 1) % scenarios.length]] ?? SCENARIOS.legendary;
    const rows = keys.map((k) => CARDS[k]);
    const cards = rows.map((c) => {
      const n = (owned.get(c.id) ?? 0) + 1;
      owned.set(c.id, n);
      return { ...c, isNew: n === 1, owned: n };
    });
    if (options.backend === '1.x') return { data: JSON.stringify(rows) };
    const cardBack = options.backDropOn?.includes(purchases) ? CARD_BACK_DROP : null;
    return { data: { packId, cards, goldBalance: gold, cardBack } };
  }

  const fake = new FakeSupabase({
    'select:card_packs': () => (options.packsError ? { error: { code: '', message: 'Failed to fetch' }, status: 0 } : { data: packs }),
    'select:player_currency': () => ({ data: [{ gold_amount: gold }] }),
    'select:player_cards': (call) => {
      const ids = (call.filters.find((f) => f[0] === 'in')?.[2] as number[] | undefined) ?? [...owned.keys()];
      return { data: ids.map((id) => ({ card_id: id, quantity: owned.get(id) ?? 0 })) };
    },
    ...(options.backend === '1.x' ? { 'rpc:purchase_card_pack': (call) => buy(Number(call.args?.p_pack_id)) } : { 'rpc:buy_pack': (call) => buy(Number(call.args?.p_pack_id)) }),
  });
  return { fake, purchases: () => purchases, gold: () => gold, attempts: () => attempts };
}

/** Installs the fake as the app's (cached) services. */
export function installFakeStore(options: FakeStoreOptions = {}): FakeStore {
  const store = createFakeStore(options);
  setServices(createSupabaseServices(store.fake.client, new Capabilities()), { cached: true });
  return store;
}
