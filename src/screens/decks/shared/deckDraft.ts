/**
 * The deck being edited, as a pure reducer: add/remove copies within the mirrored rules, rename,
 * reset to what the server returned, and remember server refusals until the deck changes.
 */
import { DECK_SIZE, normalizeDeckCards, type DeckIssue } from '../../../data/rules';
import type { CardDef, DeckCard } from '../../../data/types';
import { checkAdd } from './cardModel';

export interface DeckDraft {
  name: string;
  /** Normalised: one entry per card id, quantity ≥ 1, sorted by id. */
  cards: DeckCard[];
  /** What was loaded or last saved (for "unsaved changes"). */
  baseline: { name: string; cards: DeckCard[] };
  /** Issues the server answered on the last save attempt; cleared by the next change. */
  serverIssues: DeckIssue[];
}

export type DraftAction =
  | { type: 'add'; card: Pick<CardDef, 'id' | 'rarity'>; owned: ReadonlyMap<number, number>; count?: number }
  | { type: 'remove'; cardId: number; count?: number }
  | { type: 'rename'; name: string }
  | { type: 'reset'; name: string; cards: readonly DeckCard[] }
  /** The server stored `sent`: only the baseline moves; edits made while saving stay unsaved. */
  | { type: 'saved'; sent: { name: string; cards: readonly DeckCard[] } }
  /** The server refused `sent`; ignored when the deck changed since (the issues may not apply). */
  | { type: 'serverIssues'; issues: DeckIssue[]; sent?: { name: string; cards: readonly DeckCard[] } }
  | { type: 'clear' };

export function createDraft(name: string, cards: readonly DeckCard[]): DeckDraft {
  const normal = normalizeDeckCards(cards);
  return { name, cards: normal, baseline: { name, cards: normal }, serverIssues: [] };
}

function setQuantity(cards: readonly DeckCard[], cardId: number, quantity: number): DeckCard[] {
  const rest = cards.filter((c) => c.cardId !== cardId);
  return quantity > 0 ? normalizeDeckCards([...rest, { cardId, quantity }]) : rest;
}

export function draftReducer(state: DeckDraft, action: DraftAction): DeckDraft {
  switch (action.type) {
    case 'add': {
      const check = checkAdd(action.card, state.cards, action.owned);
      const n = Math.min(action.count ?? 1, check.addable);
      if (n <= 0) return state;
      return { ...state, cards: setQuantity(state.cards, action.card.id, check.inDeck + n), serverIssues: [] };
    }
    case 'remove': {
      const inDeck = state.cards.find((c) => c.cardId === action.cardId)?.quantity ?? 0;
      if (inDeck === 0) return state;
      return { ...state, cards: setQuantity(state.cards, action.cardId, inDeck - (action.count ?? 1)), serverIssues: [] };
    }
    case 'rename':
      return action.name === state.name ? state : { ...state, name: action.name, serverIssues: [] };
    case 'reset':
      return createDraft(action.name, action.cards);
    case 'saved':
      return { ...state, baseline: { name: action.sent.name, cards: normalizeDeckCards(action.sent.cards) }, serverIssues: [] };
    case 'serverIssues':
      if (action.sent && signature(action.sent.name, action.sent.cards) !== signature(state.name, state.cards)) return state;
      return { ...state, serverIssues: action.issues };
    case 'clear':
      return state.cards.length ? { ...state, cards: [], serverIssues: [] } : state;
    default:
      return state;
  }
}

const signature = (name: string, cards: readonly DeckCard[]) => `${name.trim()}|${normalizeDeckCards(cards).map((c) => `${c.cardId}x${c.quantity}`).join(',')}`;

export const isDirty = (d: DeckDraft): boolean => signature(d.name, d.cards) !== signature(d.baseline.name, d.baseline.cards);

export const quantityOf = (d: Pick<DeckDraft, 'cards'>, cardId: number): number => d.cards.find((c) => c.cardId === cardId)?.quantity ?? 0;

export const isFull = (cards: readonly DeckCard[]): boolean => cards.reduce((n, c) => n + c.quantity, 0) >= DECK_SIZE;
