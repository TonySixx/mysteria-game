/**
 * Client copies of the server's input rules (BACKEND-DESIGN §7–§8: `save_deck`, `deck_problem`,
 * `username_problem`) for instant feedback in the UI. They are UX only — the database is the
 * authority — but must not be looser than it, or players see errors only after submitting.
 */
import type { Rarity } from '../domain/types';
import type { CardDef, Challenge, ChallengeBoard, DeckCard, PlayerChallenge, UsernameProblem } from './types';

export const DECK_SIZE = 30;
export const MAX_COPIES = 2;
export const MAX_LEGENDARY_COPIES = 1;
export const MAX_DECKS = 20;
export const DECK_NAME_MAX = 40;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const PASSWORD_MIN = 6;
/** Chat input limit of the client (the server trims at 200). */
export const CHAT_MAX = 100;

/** Server codes (`save_deck` / `deck_problem`), in the order the server checks them. */
export type DeckIssueCode = 'deck_name_invalid' | 'invalid_cards' | 'unknown_card' | 'too_many_copies' | 'legendary_limit' | 'deck_size' | 'card_not_owned' | 'deck_limit';

export interface DeckIssue {
  code: DeckIssueCode;
  message: string;
  /** The card concerned, for per-card issues. */
  cardId?: number;
}

export const DECK_ISSUE_MESSAGES: Readonly<Record<DeckIssueCode, string>> = {
  deck_name_invalid: `Give the deck a name of 1–${DECK_NAME_MAX} characters.`,
  invalid_cards: 'The deck could not be read. Please reload and try again.',
  unknown_card: 'This deck contains a card that no longer exists.',
  too_many_copies: `A deck can contain at most ${MAX_COPIES} copies of a card.`,
  legendary_limit: 'A deck can contain only one copy of each legendary card.',
  deck_size: `A deck must contain exactly ${DECK_SIZE} cards.`,
  card_not_owned: 'You can only use cards you own, and no more copies than you own.',
  deck_limit: `You can have at most ${MAX_DECKS} decks. Delete one to create a new deck.`,
};

/**
 * Characters a deck name may not contain: control (Cc), format (Cf: zero-width, bidi
 * overrides, soft hyphen, …) and line/paragraph separators. A superset of what the server's
 * `[[:cntrl:]]` refuses under any database locale (review I1), so the client never accepts a
 * name the server rejects.
 */
const CONTROL_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export function deckNameProblem(name: string): 'deck_name_invalid' | null {
  const trimmed = name.trim();
  const length = [...trimmed].length;
  return length < 1 || length > DECK_NAME_MAX || CONTROL_CHARS.test(trimmed) ? 'deck_name_invalid' : null;
}

export interface DeckValidationContext {
  /** Card catalogue (rarity, existence). */
  cards: ReadonlyMap<number, Pick<CardDef, 'rarity'>> | readonly Pick<CardDef, 'id' | 'rarity'>[];
  /** Copies owned per card id. */
  owned: ReadonlyMap<number, number>;
  /** Decks the player has now; with `creating` checks the deck limit. */
  deckCount?: number;
  creating?: boolean;
}

function rarityLookup(cards: DeckValidationContext['cards']): ReadonlyMap<number, Rarity | null> {
  if (cards instanceof Map) return new Map([...cards].map(([id, c]) => [id, c.rarity]));
  return new Map((cards as readonly Pick<CardDef, 'id' | 'rarity'>[]).map((c) => [c.id, c.rarity]));
}

/** Merges duplicate card ids (the server sums them too). */
export function normalizeDeckCards(cards: readonly DeckCard[]): DeckCard[] {
  const sums = new Map<number, number>();
  for (const c of cards) sums.set(c.cardId, (sums.get(c.cardId) ?? 0) + c.quantity);
  return [...sums].filter(([, q]) => q !== 0).map(([cardId, quantity]) => ({ cardId, quantity })).sort((a, b) => a.cardId - b.cardId);
}

export const deckSize = (cards: readonly DeckCard[]): number => cards.reduce((n, c) => n + c.quantity, 0);

/**
 * Every rule a deck breaks, in the server's order (the first one is what the server would
 * answer). Empty = saveable. Per-card issues carry `cardId` so the builder can mark the card.
 */
export function validateDeck(name: string, cards: readonly DeckCard[], context: DeckValidationContext): DeckIssue[] {
  const issues: DeckIssue[] = [];
  const add = (code: DeckIssueCode, cardId?: number) => issues.push(cardId === undefined ? { code, message: DECK_ISSUE_MESSAGES[code] } : { code, message: DECK_ISSUE_MESSAGES[code], cardId });
  if (deckNameProblem(name)) add('deck_name_invalid');
  // Whole positive numbers only, as the server reads them (review I2).
  if (cards.some((c) => !Number.isInteger(c.cardId) || !Number.isInteger(c.quantity) || c.quantity < 0)) {
    add('invalid_cards');
    return issues;
  }
  const list = normalizeDeckCards(cards);
  const rarity = rarityLookup(context.cards);
  for (const c of list) if (!rarity.has(c.cardId)) add('unknown_card', c.cardId);
  for (const c of list) if (c.quantity < 1 || c.quantity > MAX_COPIES) add('too_many_copies', c.cardId);
  for (const c of list) if (rarity.get(c.cardId) === 'legendary' && c.quantity > MAX_LEGENDARY_COPIES) add('legendary_limit', c.cardId);
  if (deckSize(list) !== DECK_SIZE) add('deck_size');
  for (const c of list) if (c.quantity > (context.owned.get(c.cardId) ?? 0)) add('card_not_owned', c.cardId);
  if (context.creating && (context.deckCount ?? 0) >= MAX_DECKS) add('deck_limit');
  return issues;
}

/** How many more copies of a card may be added (0 = none): copies, legendary and owned limits and the deck size. */
export function copiesAddable(cardId: number, cardRarity: Rarity | null, cards: readonly DeckCard[], owned: ReadonlyMap<number, number>): number {
  const list = normalizeDeckCards(cards);
  const inDeck = list.find((c) => c.cardId === cardId)?.quantity ?? 0;
  const perCard = cardRarity === 'legendary' ? MAX_LEGENDARY_COPIES : MAX_COPIES;
  return Math.max(0, Math.min(perCard - inDeck, (owned.get(cardId) ?? 0) - inDeck, DECK_SIZE - deckSize(list)));
}

// ---------------------------------------------------------------------------------------------
// Usernames (BACKEND-DESIGN §8, SQL `username_problem`)

/** (a) The WHOLE name, lower-cased without digits, `_` and `-`, is a reserved word (Admin1, Mod_2, A_I, Nyx-the-Seer). */
const RESERVED_EXACT =
  /^(admin|administrator|mod|moderator|mysteria|system|support|operator|staff|server|official|root|null|undefined|deleted|unknown|ai|bot|computer|ignis|maren|sistermaren|nyx|nyxtheseer|borin|borinstonewall|ragna|ragnaironfist|eira|eirafrost)$/;
/** (b) The name without digits, lower-cased, starts with a staff word and `_` / `-` (Admin1-Bob, Official-News). */
const RESERVED_PREFIX = /^(admin|administrator|moderator|mysteria|official)[_-]/;

/** `null` = allowed by the rules (availability is checked separately). Same codes as the server. */
export function usernameProblem(username: string): Exclude<UsernameProblem, 'taken' | 'rename_too_soon'> | null {
  if (!username) return 'required';
  const length = [...username].length;
  if (length < USERNAME_MIN) return 'too_short';
  if (length > USERNAME_MAX) return 'too_long';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(username)) return 'invalid_characters';
  // A short word inside a longer name never counts (Ai-Lin, Kaiser, Bob_Admin are allowed).
  const lower = username.toLowerCase();
  if (RESERVED_EXACT.test(lower.replace(/[0-9_-]/g, '')) || RESERVED_PREFIX.test(lower.replace(/[0-9]/g, ''))) return 'reserved';
  return null;
}

export const USERNAME_PROBLEM_MESSAGES: Readonly<Record<UsernameProblem, string>> = {
  required: 'Please choose a username.',
  too_short: `Username must be at least ${USERNAME_MIN} characters long.`,
  too_long: `Username can be at most ${USERNAME_MAX} characters long.`,
  invalid_characters: 'Use only letters, digits, "_" and "-", starting with a letter or digit.',
  reserved: 'This username is reserved. Please choose another one.',
  taken: 'Username already taken.',
  rename_too_soon: 'You can change your username once every 30 days.',
};

export function passwordProblem(password: string): string | null {
  return password.length < PASSWORD_MIN ? `Password must be at least ${PASSWORD_MIN} characters long.` : null;
}

export function emailProblem(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Please enter a valid e-mail address.';
}

// ---------------------------------------------------------------------------------------------
// Challenges (PARITY §4.7)

const PERIOD_MS = { daily: 24 * 3600_000, weekly: 7 * 24 * 3600_000 } as const;

/** When daily/weekly progress resets: `last_reset` + period (as the server's reset rule). */
export function challengeResetsAt(resetPeriod: Challenge['resetPeriod'], lastReset: string | null): string | null {
  if (!resetPeriod || !lastReset) return null;
  const start = Date.parse(lastReset);
  return Number.isNaN(start) ? null : new Date(start + PERIOD_MS[resetPeriod]).toISOString();
}

const ORDER = (c: Challenge) => (c.resetPeriod === null ? 0 : c.resetPeriod === 'daily' ? 1 : 2);

/** Active and available lists in the 1.x order: unlimited → daily → weekly, then by id. */
export function challengeBoard(all: readonly Challenge[], mine: readonly PlayerChallenge[]): ChallengeBoard {
  const byOrder = (a: Challenge, b: Challenge) => ORDER(a) - ORDER(b) || a.id - b.id;
  const accepted = new Set(mine.map((m) => m.challenge.id));
  return {
    active: [...mine].sort((a, b) => byOrder(a.challenge, b.challenge)),
    available: all.filter((c) => !accepted.has(c.id)).sort(byOrder),
    canClaim: true,
  };
}

/** The claim button is enabled for completed, unclaimed challenges only. */
export const isClaimable = (c: PlayerChallenge): boolean => c.completed && !c.rewardClaimed;
