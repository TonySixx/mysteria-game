import { describe, expect, it } from 'vitest';
import { DECK_SIZE, validateDeck } from '../../../data/rules';
import type { CardDef, DeckCard } from '../../../data/types';
import { CATALOG } from '../testing/catalog.fixture';
import { autoDeck, starterOwned, veteranOwned } from '../testing/scenarios';
import { cardKeywords, catalogMap, checkAdd, collectionCount, collectionProgress, DEFAULT_FILTERS, deckEntries, filterCards, manaCurve, summarizeDeck, type CardFilters } from './cardModel';
import { createDraft, draftReducer, isDirty } from './deckDraft';

const byId = catalogMap(CATALOG);
const card = (name: string): CardDef => {
  const c = CATALOG.find((x) => x.name === name);
  if (!c) throw new Error(`no card ${name}`);
  return c;
};
const legendary = CATALOG.find((c) => c.rarity === 'legendary')!;
const common = CATALOG.find((c) => c.rarity === 'common')!;
const all = new Map(CATALOG.map((c) => [c.id, 3]));
const f = (over: Partial<CardFilters>): CardFilters => ({ ...DEFAULT_FILTERS, ownedOnly: false, ...over });

describe('filters (PARITY 96)', () => {
  it('mana buckets 0–6 and 7+', () => {
    expect(filterCards(CATALOG, f({ mana: 7 }), all).every((c) => c.manaCost >= 7)).toBe(true);
    expect(filterCards(CATALOG, f({ mana: 3 }), all).every((c) => c.manaCost === 3)).toBe(true);
    expect(filterCards(CATALOG, f({ mana: 7 }), all).some((c) => c.manaCost === 10)).toBe(true);
  });
  it('type, rarity and owned-only', () => {
    expect(filterCards(CATALOG, f({ type: 'secret' }), all)).toHaveLength(6);
    expect(filterCards(CATALOG, f({ rarity: 'legendary' }), all)).toHaveLength(24);
    const starter = starterOwned();
    expect(filterCards(CATALOG, f({ ownedOnly: true }), starter)).toHaveLength(starter.size);
  });
  it('search covers name and description, all words, ignoring case and accents', () => {
    expect(filterCards(CATALOG, f({ query: 'FIREBALL' }), all).map((c) => c.name)).toContain('Fireball');
    expect(filterCards(CATALOG, f({ query: 'divine shield' }), all).length).toBeGreaterThan(1);
    expect(filterCards(CATALOG, f({ query: 'fíre damage' }), all).every((c) => /fire/i.test(c.name + c.effect) && /damage/i.test(c.name + c.effect))).toBe(true);
    expect(filterCards(CATALOG, f({ query: 'zzzz' }), all)).toEqual([]);
  });
  it('keyword filter uses the explained abilities', () => {
    expect(filterCards(CATALOG, f({ keyword: 'taunt' }), all).every((c) => cardKeywords(c).includes('taunt'))).toBe(true);
    expect(cardKeywords(card('Light Champion'))).toContain('divineShield');
  });
  it('sorts by name, rarity and owned', () => {
    const names = filterCards(CATALOG, f({ sort: 'name' }), all).map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    expect(filterCards(CATALOG, f({ sort: 'rarity' }), all)[0].rarity).toBe('legendary');
  });
  it('Collection: owned/total counts distinct cards, progress per rarity', () => {
    const owned = veteranOwned();
    const count = collectionCount(CATALOG, owned);
    expect(count.total).toBe(CATALOG.length);
    expect(count.owned).toBe([...owned.keys()].length);
    const progress = collectionProgress(CATALOG, owned);
    expect(progress.reduce((n, p) => n + p.total, 0)).toBe(CATALOG.length);
    expect(progress.reduce((n, p) => n + p.owned, 0)).toBe(count.owned);
  });
});

describe('copy limits (PARITY 95)', () => {
  const ownedOf = (id: number, n: number) => new Map([[id, n]]);
  it('not owned', () => {
    expect(checkAdd(common, [], new Map())).toMatchObject({ addable: 0, block: 'not_owned' });
  });
  it('owned once → only one copy', () => {
    expect(checkAdd(common, [], ownedOf(common.id, 1)).addable).toBe(1);
    expect(checkAdd(common, [{ cardId: common.id, quantity: 1 }], ownedOf(common.id, 1))).toMatchObject({ addable: 0, block: 'owned_limit', reason: 'You own only 1 copy.' });
  });
  it('at most 2 copies, legendary 1', () => {
    expect(checkAdd(common, [{ cardId: common.id, quantity: 2 }], ownedOf(common.id, 5)).block).toBe('copy_limit');
    expect(checkAdd(legendary, [], ownedOf(legendary.id, 3)).addable).toBe(1);
    expect(checkAdd(legendary, [{ cardId: legendary.id, quantity: 1 }], ownedOf(legendary.id, 3)).block).toBe('legendary_limit');
  });
  it('deck full at 30', () => {
    const owned = veteranOwned();
    const deck = autoDeck(owned, (c) => c.rarity !== 'legendary', CATALOG);
    expect(deck.reduce((n, c) => n + c.quantity, 0)).toBe(DECK_SIZE);
    const outside = CATALOG.find((c) => (owned.get(c.id) ?? 0) > 0 && !deck.some((d) => d.cardId === c.id))!;
    expect(checkAdd(outside, deck, owned)).toMatchObject({ addable: 0, block: 'deck_full' });
  });
  it('the draft never goes past the limits and tracks unsaved changes', () => {
    const owned = ownedOf(common.id, 1);
    let d = createDraft('Deck', []);
    d = draftReducer(d, { type: 'add', card: common, owned });
    d = draftReducer(d, { type: 'add', card: common, owned });
    expect(d.cards).toEqual([{ cardId: common.id, quantity: 1 }]);
    expect(isDirty(d)).toBe(true);
    d = draftReducer(d, { type: 'serverIssues', issues: [{ code: 'deck_size', message: 'x' }] });
    d = draftReducer(d, { type: 'remove', cardId: common.id });
    expect(d.cards).toEqual([]);
    expect(d.serverIssues).toEqual([]);
    expect(isDirty(d)).toBe(false);
    expect(isDirty(draftReducer(d, { type: 'rename', name: ' Deck ' }))).toBe(false);
  });

  it('a save moves only the baseline; a refusal of an older version is dropped (review H1)', () => {
    const issue = { code: 'deck_size' as const, message: 'x' };
    let d = createDraft('A', [{ cardId: common.id, quantity: 1 }]);
    d = draftReducer(d, { type: 'rename', name: 'B' });
    const sent = { name: 'B', cards: d.cards };
    d = draftReducer(d, { type: 'rename', name: 'C' }); // typed while the request runs
    const saved = draftReducer(d, { type: 'saved', sent });
    expect(saved.name).toBe('C');
    expect(saved.baseline.name).toBe('B');
    expect(isDirty(saved)).toBe(true);
    expect(isDirty(draftReducer(saved, { type: 'rename', name: 'B' }))).toBe(false);
    expect(draftReducer(d, { type: 'serverIssues', issues: [issue], sent }).serverIssues).toEqual([]);
    expect(draftReducer(d, { type: 'serverIssues', issues: [issue], sent: { name: 'C', cards: d.cards } }).serverIssues).toEqual([issue]);
  });
});

describe('deck summary', () => {
  it('curve, sorted entries and playability match the server rules', () => {
    const owned = veteranOwned();
    const cards: DeckCard[] = autoDeck(owned, () => true, CATALOG);
    const s = summarizeDeck({ name: 'A', cards }, byId, owned);
    expect(s.size).toBe(30);
    expect(s.curve.reduce((a, b) => a + b, 0)).toBe(30);
    expect(manaCurve(cards, byId)).toEqual(s.curve);
    expect(s.playable).toBe(validateDeck('A', cards, { cards: byId, owned }).length === 0);
    const costs = deckEntries(cards, byId).map((e) => e.card.manaCost);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
  });
});
