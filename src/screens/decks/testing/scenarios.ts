/**
 * Named player states for tests and the `?v2=1&dev=decks&scenario=<id>` gallery: a brand-new
 * player (starter collection + active Starter Deck), a veteran with a big collection and decks in
 * every state, a player at the deck limit, no decks, failing reads, slow network, a server
 * refusal on save. Not imported by production code.
 */
import { MAX_COPIES, MAX_DECKS, MAX_LEGENDARY_COPIES, DECK_SIZE } from '../../../data/rules';
import type { CardDef, Deck, DeckCard } from '../../../data/types';
import { CATALOG, STARTER_COLLECTION_IDS, STARTER_DECK_IDS } from './catalog.fixture';
import { FakeBackend, type FakeBackendOptions } from './fakeServices';

export type ScenarioId = 'new' | 'veteran' | 'limit' | 'empty' | 'error' | 'slow' | 'refuse';
export const SCENARIOS: readonly ScenarioId[] = ['new', 'veteran', 'limit', 'empty', 'error', 'slow', 'refuse'];

const at = (day: number) => new Date(Date.UTC(2026, 10, day, 12)).toISOString();

export const starterOwned = (): Map<number, number> => new Map(STARTER_COLLECTION_IDS.map((id) => [id, 2]));

/** Owns most cards (legendaries once, epics 1–2, the rest 2–3), leaves a few unowned. */
export function veteranOwned(catalog: readonly CardDef[] = CATALOG): Map<number, number> {
  const owned = new Map<number, number>();
  const starter = new Set(STARTER_COLLECTION_IDS);
  catalog.forEach((c, i) => {
    if (starter.has(c.id)) {
      owned.set(c.id, 2 + (i % 2));
      return;
    }
    if (i % 11 === 7) return; // ~14 cards not owned yet
    const n = c.rarity === 'legendary' ? 1 : c.rarity === 'epic' ? 1 + (i % 2) : 2 + (i % 2);
    owned.set(c.id, n);
  });
  return owned;
}

/** A playable 30-card deck from the owned cards matching `pick`, filled up with cheap owned cards. */
export function autoDeck(owned: ReadonlyMap<number, number>, pick: (c: CardDef) => boolean, catalog: readonly CardDef[] = CATALOG, size = DECK_SIZE): DeckCard[] {
  const out = new Map<number, number>();
  let total = 0;
  const take = (list: readonly CardDef[]) => {
    for (const c of list) {
      if (total >= size) return;
      const limit = Math.min(c.rarity === 'legendary' ? MAX_LEGENDARY_COPIES : MAX_COPIES, owned.get(c.id) ?? 0);
      const have = out.get(c.id) ?? 0;
      const n = Math.min(limit - have, size - total);
      if (n > 0) {
        out.set(c.id, have + n);
        total += n;
      }
    }
  };
  take(catalog.filter(pick));
  take([...catalog].sort((a, b) => a.manaCost - b.manaCost));
  return [...out].map(([cardId, quantity]) => ({ cardId, quantity }));
}

const starterCards = (): DeckCard[] => STARTER_DECK_IDS.map((cardId) => ({ cardId, quantity: 2 }));

function veteranDecks(owned: ReadonlyMap<number, number>): Deck[] {
  const has = (re: RegExp) => (c: CardDef) => re.test(`${c.name} ${c.effect}`);
  const unfinished = autoDeck(owned, has(/shadow|curse|dark|soul/i), CATALOG, 24);
  return [
    { id: 'd-frost', name: 'Frost Tempo', isActive: true, cards: autoDeck(owned, has(/frost|freez|ice|water/i)), createdAt: at(3), updatedAt: at(20) },
    { id: 'd-holy', name: 'Holy Light Control', isActive: false, cards: autoDeck(owned, has(/holy|heal|divine|light|restore/i)), createdAt: at(4), updatedAt: at(18) },
    { id: 'd-long', name: 'Embers of the Sanctum: Rising Phoenix II', isActive: false, cards: autoDeck(owned, has(/fire|flame|burn|ember|inferno|phoenix/i)), createdAt: at(5), updatedAt: at(16) },
    { id: 'd-shadow', name: 'Unfinished Shadow', isActive: false, cards: unfinished, createdAt: at(6), updatedAt: at(22) },
    { id: 'd-dragons', name: 'Dragons!', isActive: false, cards: autoDeck(owned, (c) => c.rarity === 'legendary' || c.manaCost >= 6), createdAt: at(7), updatedAt: at(12) },
    { id: 'd-starter', name: 'Starter Deck', isActive: false, cards: starterCards(), createdAt: at(1), updatedAt: at(1) },
  ];
}

function limitDecks(owned: ReadonlyMap<number, number>): Deck[] {
  const names = ['Frost Tempo', 'Holy Light', 'Fire Rush', 'Arcane Control', 'Nature Swarm', 'Shadow Pact', 'Taunt Wall', 'Spell Storm', 'Big Minions', 'Secrets', 'Midrange', 'Freeze Mage', 'Divine Knights', 'Mana Ramp', 'Card Draw', 'Budget Aggro', 'Dragons', 'Golems', 'Elementals'];
  const decks = names.map((name, i): Deck => ({ id: `d-l${i}`, name, isActive: false, cards: autoDeck(owned, (c) => (c.id + i) % 3 === 0), createdAt: at(1 + (i % 28)), updatedAt: at(1 + (i % 28)) }));
  return [{ id: 'd-starter', name: 'Starter Deck', isActive: true, cards: starterCards(), createdAt: at(1), updatedAt: at(2) }, ...decks].slice(0, MAX_DECKS);
}

export function scenarioOptions(id: ScenarioId): FakeBackendOptions {
  switch (id) {
    case 'new':
      return { owned: starterOwned(), decks: [{ id: 'd-starter', name: 'Starter Deck', isActive: true, cards: starterCards(), createdAt: at(30), updatedAt: at(30) }], gold: 500, latency: 120 };
    case 'empty':
      return { owned: starterOwned(), decks: [], gold: 500, latency: 120 };
    case 'limit': {
      const owned = veteranOwned();
      return { owned, decks: limitDecks(owned), gold: 1250, latency: 120 };
    }
    case 'error':
      return { owned: starterOwned(), decks: [], failReads: 'network', latency: 400 };
    case 'slow': {
      const owned = veteranOwned();
      return { owned, decks: veteranDecks(owned), gold: 1250, latency: 2500 };
    }
    case 'refuse': {
      const owned = veteranOwned();
      const decks = veteranDecks(owned);
      const firstCard = decks[0].cards[0].cardId;
      return { owned, decks, gold: 1250, latency: 300, refuseSave: [{ code: 'card_not_owned', message: 'You can only use cards you own, and no more copies than you own.', cardId: firstCard }] };
    }
    default: {
      const owned = veteranOwned();
      return { owned, decks: veteranDecks(owned), gold: 1250, latency: 150 };
    }
  }
}

export function createScenario(id: ScenarioId, overrides: Partial<FakeBackendOptions> = {}): FakeBackend {
  return new FakeBackend({ ...scenarioOptions(id), ...overrides });
}

export const isScenario = (value: string | null): value is ScenarioId => value !== null && (SCENARIOS as readonly string[]).includes(value);
