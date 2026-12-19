/**
 * Pure card and deck logic of the collection and the deck builder: keywords in plain words,
 * filters, search, sorting, mana curve, deck summaries and the reason a card cannot be added.
 * Rules come from `src/data/rules.ts` (the server's mirror); nothing here decides ownership.
 */
import { copiesAddable, DECK_SIZE, deckSize, MAX_COPIES, MAX_LEGENDARY_COPIES, normalizeDeckCards, validateDeck, type DeckIssue } from '../../../data/rules';
import type { CardDef, Deck, DeckCard } from '../../../data/types';
import type { CardType, Rarity } from '../../../domain/types';

export const RARITY_ORDER: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const RARITY_RANK: Readonly<Record<Rarity, number>> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
export const rarityRank = (rarity: Rarity | null): number => (rarity ? RARITY_RANK[rarity] : -1);

/** "Minion" is the player-facing name of a unit (1.x builder). */
export const TYPE_LABELS: Readonly<Record<CardType, string>> = { unit: 'Minion', spell: 'Spell', secret: 'Secret' };
export const TYPE_PLURAL: Readonly<Record<CardType, string>> = { unit: 'Minions', spell: 'Spells', secret: 'Secrets' };

// ---------------------------------------------------------------------------------------------
// Keywords

export type KeywordId = 'taunt' | 'divineShield' | 'freeze' | 'overload' | 'secret' | 'aoe' | 'onPlay' | 'onDeath' | 'draw' | 'heal' | 'spellPower' | 'cannotAttack';

export interface KeywordDef {
  id: KeywordId;
  label: string;
  /** Plain-words explanation (the 1.x "Card Abilities Guide" text where it has one, PARITY 98). */
  text: string;
  test: (card: Pick<CardDef, 'effect' | 'type'>) => boolean;
}

const has = (re: RegExp) => (card: Pick<CardDef, 'effect'>) => re.test(card.effect);

export const KEYWORDS: readonly KeywordDef[] = [
  {
    id: 'taunt',
    label: 'Taunt',
    text: 'Units with Taunt must be attacked first by the opponent before they can attack other minions or your hero. This creates a defensive barrier protecting your other minions and hero.',
    test: has(/\btaunt\b/i),
  },
  {
    id: 'divineShield',
    label: 'Divine Shield',
    text: 'A unit with Divine Shield will ignore the first instance of damage it receives, regardless of how much damage it would be. The shield is broken after absorbing one attack or damaging effect.',
    test: has(/divine shield/i),
  },
  {
    id: 'freeze',
    label: 'Freeze',
    text: 'Frozen units cannot attack during their next turn. Units typically become frozen through spell effects or abilities of other units. Frozen units are visually indicated by a snowflake icon.',
    test: has(/\bfreez|\bfrozen\b/i),
  },
  {
    id: 'secret',
    label: 'Secret',
    text: "Secrets are special cards that are played but don't take effect immediately. They remain hidden from your opponent and trigger automatically during your opponent's turn when specific conditions are met. Once triggered, the secret is revealed and its effect is applied.",
    test: (card) => card.type === 'secret',
  },
  {
    id: 'overload',
    label: 'Overload',
    text: 'When you play a card with Overload, some of your mana crystals will be locked during your next turn, reducing the amount of mana available. The number after Overload indicates how many mana crystals will be locked.',
    test: has(/overload/i),
  },
  {
    id: 'aoe',
    label: 'Area of Effect',
    text: 'Area of Effect spells deal damage or apply effects to multiple units at once, often all enemy units or all units on the board, rather than targeting a single unit. These are powerful tools for clearing the board.',
    test: has(/\ball (?:other |enemy |friendly |your )?(?:minions|units|characters|enemies)\b|\ball enemies\b|\bto all\b/i),
  },
  {
    id: 'onPlay',
    label: 'On play',
    text: 'The effect happens once, at the moment you play the card from your hand.',
    test: has(/when played|when you play this|\bon play\b/i),
  },
  {
    id: 'onDeath',
    label: 'On death',
    text: 'The effect happens when this minion dies.',
    test: has(/when this minion dies|\bdeathrattle\b/i),
  },
  {
    id: 'draw',
    label: 'Card draw',
    text: 'Puts more cards into your hand (or shuffles cards into a deck).',
    test: has(/\bdraw|shuffle/i),
  },
  {
    id: 'heal',
    label: 'Healing',
    text: 'Restores health to your hero or your minions. Health never goes above its maximum.',
    test: has(/\brestore|\bheal/i),
  },
  {
    id: 'spellPower',
    label: 'Spell synergy',
    text: 'Gets stronger or reacts whenever a spell is cast.',
    test: has(/cast a spell|casts a spell|spell is cast/i),
  },
  {
    id: 'cannotAttack',
    label: 'Cannot attack',
    text: 'This minion never attacks (or not on the turn it is played). It is there to defend or for its effect.',
    test: has(/cannot attack/i),
  },
];

export const KEYWORD_BY_ID: ReadonlyMap<KeywordId, KeywordDef> = new Map(KEYWORDS.map((k) => [k.id, k]));

const keywordCache = new WeakMap<object, KeywordId[]>();

/** Keywords a card has, in `KEYWORDS` order (cached per card object). */
export function cardKeywords(card: Pick<CardDef, 'effect' | 'type'>): KeywordId[] {
  let list = keywordCache.get(card);
  if (!list) {
    list = KEYWORDS.filter((k) => k.test(card)).map((k) => k.id);
    keywordCache.set(card, list);
  }
  return list;
}

/** Card Types section of the 1.x guide (PARITY 98). */
export const CARD_TYPE_TEXT: Readonly<Record<CardType, string>> = {
  unit: 'Units that remain on the board and can attack. They have attack and health values.',
  spell: 'One-time effects that are played and immediately take effect.',
  secret: "Hidden cards that trigger when specific conditions are met during your opponent's turn.",
};

// ---------------------------------------------------------------------------------------------
// Filters

/** Mana filter buckets: 0–6 and "7+" (PARITY 96). */
export type ManaBucket = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const MANA_BUCKETS: readonly ManaBucket[] = [0, 1, 2, 3, 4, 5, 6, 7];
export const manaBucket = (cost: number): ManaBucket => Math.max(0, Math.min(7, Math.floor(cost))) as ManaBucket;
export const manaBucketLabel = (bucket: ManaBucket): string => (bucket === 7 ? '7+' : String(bucket));

export type SortKey = 'mana' | 'name' | 'rarity' | 'attack' | 'health' | 'owned';
export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  mana: 'Mana cost',
  name: 'Name',
  rarity: 'Rarity',
  attack: 'Attack',
  health: 'Health',
  owned: 'Copies owned',
};

export interface CardFilters {
  query: string;
  mana: ManaBucket | 'all';
  type: CardType | 'all';
  rarity: Rarity | 'all';
  keyword: KeywordId | 'all';
  ownedOnly: boolean;
  sort: SortKey;
}

/** 1.x defaults: everything, owned only (PARITY §4.4 "Show Only Owned Cards" default on). */
export const DEFAULT_FILTERS: CardFilters = { query: '', mana: 'all', type: 'all', rarity: 'all', keyword: 'all', ownedOnly: true, sort: 'mana' };

/** Lower-case and strip diacritics so "eira" finds "Eíra". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const searchCache = new WeakMap<object, string>();
function searchText(card: CardDef): string {
  let text = searchCache.get(card);
  if (text === undefined) {
    text = fold(`${card.name}\n${card.effect}\n${TYPE_LABELS[card.type]}`);
    searchCache.set(card, text);
  }
  return text;
}

/** Every whitespace-separated term must appear in the name, the text or the type. */
export function matchesQuery(card: CardDef, query: string): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = searchText(card);
  return terms.every((t) => text.includes(t));
}

export function activeFilterCount(f: CardFilters, defaults: CardFilters = DEFAULT_FILTERS): number {
  return (
    (f.query.trim() ? 1 : 0) +
    (f.mana !== defaults.mana ? 1 : 0) +
    (f.type !== defaults.type ? 1 : 0) +
    (f.rarity !== defaults.rarity ? 1 : 0) +
    (f.keyword !== defaults.keyword ? 1 : 0) +
    (f.ownedOnly !== defaults.ownedOnly ? 1 : 0)
  );
}

const byName = (a: CardDef, b: CardDef) => a.name.localeCompare(b.name, 'en');
const byMana = (a: CardDef, b: CardDef) => a.manaCost - b.manaCost || byName(a, b);

export function compareCards(sort: SortKey, owned: ReadonlyMap<number, number>): (a: CardDef, b: CardDef) => number {
  switch (sort) {
    case 'name':
      return byName;
    case 'rarity':
      return (a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || byMana(a, b);
    case 'attack':
      return (a, b) => (b.attack ?? -1) - (a.attack ?? -1) || byMana(a, b);
    case 'health':
      return (a, b) => (b.health ?? -1) - (a.health ?? -1) || byMana(a, b);
    case 'owned':
      return (a, b) => (owned.get(b.id) ?? 0) - (owned.get(a.id) ?? 0) || byMana(a, b);
    default:
      return byMana;
  }
}

/** The cards to show for a filter set, sorted. */
export function filterCards(cards: readonly CardDef[], f: CardFilters, owned: ReadonlyMap<number, number>): CardDef[] {
  const out = cards.filter(
    (c) =>
      (f.mana === 'all' || manaBucket(c.manaCost) === f.mana) &&
      (f.type === 'all' || c.type === f.type) &&
      (f.rarity === 'all' || c.rarity === f.rarity) &&
      (!f.ownedOnly || (owned.get(c.id) ?? 0) > 0) &&
      (f.keyword === 'all' || cardKeywords(c).includes(f.keyword)) &&
      matchesQuery(c, f.query),
  );
  return out.sort(compareCards(f.sort, owned));
}

// ---------------------------------------------------------------------------------------------
// Collection

export const ownedMap = (mine: readonly { card: { id: number }; quantity: number }[]): Map<number, number> =>
  new Map(mine.filter((o) => o.quantity > 0).map((o) => [o.card.id, o.quantity]));

export interface RarityProgress {
  rarity: Rarity;
  owned: number;
  total: number;
}

/** "n of m collected" per rarity (distinct cards). */
export function collectionProgress(cards: readonly CardDef[], owned: ReadonlyMap<number, number>): RarityProgress[] {
  return RARITY_ORDER.map((rarity) => {
    const all = cards.filter((c) => c.rarity === rarity);
    return { rarity, owned: all.filter((c) => (owned.get(c.id) ?? 0) > 0).length, total: all.length };
  }).filter((p) => p.total > 0);
}

/** "Collection: owned/total" (distinct cards, PARITY 96). */
export function collectionCount(cards: readonly CardDef[], owned: ReadonlyMap<number, number>): { owned: number; total: number } {
  return { owned: cards.filter((c) => (owned.get(c.id) ?? 0) > 0).length, total: cards.length };
}

// ---------------------------------------------------------------------------------------------
// Deck

export const catalogMap = (cards: readonly CardDef[]): Map<number, CardDef> => new Map(cards.map((c) => [c.id, c]));

/** Mana curve: copies per bucket 0–6, 7+. */
export function manaCurve(cards: readonly DeckCard[], catalog: ReadonlyMap<number, CardDef>): number[] {
  const curve = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const c of cards) {
    const def = catalog.get(c.cardId);
    if (def) curve[manaBucket(def.manaCost)] += c.quantity;
  }
  return curve;
}

export function typeBreakdown(cards: readonly DeckCard[], catalog: ReadonlyMap<number, CardDef>): Record<CardType, number> {
  const out: Record<CardType, number> = { unit: 0, spell: 0, secret: 0 };
  for (const c of cards) {
    const def = catalog.get(c.cardId);
    if (def) out[def.type] += c.quantity;
  }
  return out;
}

/** Average mana cost of the deck's copies (0 for an empty deck). */
export function averageCost(cards: readonly DeckCard[], catalog: ReadonlyMap<number, CardDef>): number {
  let sum = 0;
  let n = 0;
  for (const c of cards) {
    const def = catalog.get(c.cardId);
    if (!def) continue;
    sum += def.manaCost * c.quantity;
    n += c.quantity;
  }
  return n ? sum / n : 0;
}

export interface DeckEntry {
  card: CardDef;
  quantity: number;
}

/** The deck's cards for the list: mana cost, then name (unknown ids are dropped). */
export function deckEntries(cards: readonly DeckCard[], catalog: ReadonlyMap<number, CardDef>): DeckEntry[] {
  const out: DeckEntry[] = [];
  for (const c of normalizeDeckCards(cards)) {
    const card = catalog.get(c.cardId);
    if (card && c.quantity > 0) out.push({ card, quantity: c.quantity });
  }
  return out.sort((a, b) => byMana(a.card, b.card));
}

/** The card that represents a deck on its tile: highest rarity, then highest cost. */
export function deckCover(cards: readonly DeckCard[], catalog: ReadonlyMap<number, CardDef>): CardDef | null {
  let best: CardDef | null = null;
  for (const c of cards) {
    const def = catalog.get(c.cardId);
    if (!def) continue;
    if (!best || rarityRank(def.rarity) > rarityRank(best.rarity) || (rarityRank(def.rarity) === rarityRank(best.rarity) && (def.manaCost > best.manaCost || (def.manaCost === best.manaCost && def.name < best.name)))) best = def;
  }
  return best;
}

export interface DeckSummary {
  size: number;
  curve: number[];
  types: Record<CardType, number>;
  /**
   * What keeps the deck out of matches: cards and size. The name is not part of it — the server
   * activates and plays decks whatever their name (1.x had no name limit) (review M1).
   */
  issues: DeckIssue[];
  playable: boolean;
  /** The name breaks the 1–40 rule (legacy 1.x deck): it plays, but must be renamed before a save. */
  nameProblem: boolean;
  cover: CardDef | null;
}

/** A deck's name for display: legacy decks may have an empty one (review L10). */
export const deckDisplayName = (deck: Pick<Deck, 'name'>): string => deck.name.trim() || 'Untitled deck';

/** Short tile status ("6 cards missing"); the full rule text goes to screen readers. */
export function deckStatusShort(summary: Pick<DeckSummary, 'playable' | 'size' | 'issues'>): string {
  if (summary.playable) return 'Ready to play';
  const missing = DECK_SIZE - summary.size;
  if (missing > 0) return `${missing} ${missing === 1 ? 'card' : 'cards'} missing`;
  if (missing < 0) return `${-missing} too many ${missing === -1 ? 'card' : 'cards'}`;
  const code = summary.issues[0]?.code;
  return code === 'card_not_owned'
    ? 'Has cards you do not own'
    : code === 'too_many_copies'
      ? 'Too many copies of a card'
      : code === 'legendary_limit'
        ? 'Too many legendary copies'
        : code === 'unknown_card'
          ? 'Has a card that no longer exists'
          : 'Cannot be played yet';
}

export function summarizeDeck(deck: Pick<Deck, 'name' | 'cards'>, catalog: ReadonlyMap<number, CardDef>, owned: ReadonlyMap<number, number>): DeckSummary {
  const all = validateDeck(deck.name, deck.cards, { cards: catalog, owned });
  const issues = all.filter((i) => i.code !== 'deck_name_invalid');
  return {
    size: deckSize(normalizeDeckCards(deck.cards)),
    curve: manaCurve(deck.cards, catalog),
    types: typeBreakdown(deck.cards, catalog),
    issues,
    playable: issues.length === 0,
    nameProblem: issues.length !== all.length,
    cover: deckCover(deck.cards, catalog),
  };
}

// ---------------------------------------------------------------------------------------------
// Why a card cannot be added

export type AddBlock = 'not_owned' | 'owned_limit' | 'legendary_limit' | 'copy_limit' | 'deck_full';

export interface AddCheck {
  /** Copies that can still be added (0 = blocked). */
  addable: number;
  inDeck: number;
  block: AddBlock | null;
  /** One short sentence for the shake bubble / tooltip. */
  reason: string | null;
}

/** Same limits as `copiesAddable` (the server's), with the first reason that applies. */
export function checkAdd(card: Pick<CardDef, 'id' | 'rarity'>, cards: readonly DeckCard[], owned: ReadonlyMap<number, number>): AddCheck {
  const inDeck = cards.find((c) => c.cardId === card.id)?.quantity ?? 0;
  const addable = copiesAddable(card.id, card.rarity, cards, owned);
  if (addable > 0) return { addable, inDeck, block: null, reason: null };
  const have = owned.get(card.id) ?? 0;
  const legendary = card.rarity === 'legendary';
  let block: AddBlock;
  if (have <= 0) block = 'not_owned';
  else if (legendary && inDeck >= MAX_LEGENDARY_COPIES) block = 'legendary_limit';
  else if (inDeck >= MAX_COPIES) block = 'copy_limit';
  else if (inDeck >= have) block = 'owned_limit';
  else block = 'deck_full';
  return { addable, inDeck, block, reason: addBlockReason(block, have) };
}

export function addBlockReason(block: AddBlock, have: number): string {
  switch (block) {
    case 'not_owned':
      return "You don't own this card yet. Find it in card packs.";
    case 'legendary_limit':
      return 'Legendary: only 1 copy per deck.';
    case 'copy_limit':
      return `At most ${MAX_COPIES} copies of a card per deck.`;
    case 'owned_limit':
      return `You own only ${have} ${have === 1 ? 'copy' : 'copies'}.`;
    default:
      return `Your deck is full (${DECK_SIZE}/${DECK_SIZE}).`;
  }
}
