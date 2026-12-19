/**
 * Decks. 2.0: the transactional RPCs `save_deck`, `delete_deck`, `set_active_deck`
 * (BACKEND-DESIGN §7.2). TRANSITIONAL (1.x schema, own-row table writes allowed by RLS):
 * ordered so that a failure never leaves the player with an empty or half-written ACTIVE deck —
 * an edit writes a complete new deck, switches the active flag to it with one UPDATE (the
 * `ensure_single_active_deck` trigger clears the others in the same statement) and only then
 * deletes the old deck.
 */
import { log } from '../../core/log';
import { DataError } from '../errors';
import { DECK_ISSUE_MESSAGES, DECK_SIZE, deckNameProblem, deckSize, MAX_COPIES, normalizeDeckCards, validateDeck, type DeckIssue, type DeckIssueCode } from '../rules';
import type { DeckService } from '../services';
import type { DeckCard, DeckDeleteResult, DeckSaveInput, DeckSaveResult } from '../types';
import { activateReplacementTransitional, insertDeckTransitional, loadDecksRaw, loadOwned, loadRarities } from './account';
import type { DataContext } from './context';
import { sortDecks } from './mappers';
import { bool, obj, run, str, strOrNull } from './raw';

export function deckValidationError(issues: readonly DeckIssue[]): DataError {
  return new DataError('validation', { message: issues[0]?.message, details: { issues } });
}

const issue = (code: DeckIssueCode, cardId?: number): DeckIssue => (cardId === undefined ? { code, message: DECK_ISSUE_MESSAGES[code] } : { code, message: DECK_ISSUE_MESSAGES[code], cardId });

/** Checks that need no data (name, copies, size), so obviously broken decks fail without a request. */
export function quickDeckIssues(name: string, cards: readonly DeckCard[]): DeckIssue[] {
  const issues: DeckIssue[] = [];
  if (deckNameProblem(name)) issues.push(issue('deck_name_invalid'));
  for (const c of cards) {
    if (!Number.isInteger(c.cardId) || !Number.isInteger(c.quantity)) return [...issues, { code: 'unknown_card', message: 'The deck could not be read. Please reload and try again.' }];
    if (c.quantity < 1 || c.quantity > MAX_COPIES) issues.push(issue('too_many_copies', c.cardId));
  }
  if (deckSize(cards) !== DECK_SIZE) issues.push(issue('deck_size'));
  return issues;
}

const notFound = () => new DataError('notFound', { message: 'This deck does not exist any more.' });

export function createDeckService(ctx: DataContext): DeckService {
  const { db } = ctx;

  async function saveTransitional(input: DeckSaveInput, name: string, cards: DeckCard[]): Promise<DeckSaveResult> {
    const uid = await ctx.uid();
    const decks = await loadDecksRaw(ctx, uid);
    const existing = input.id ? decks.find((d) => d.id === input.id) : undefined;
    if (input.id && !existing) throw notFound();
    const ids = cards.map((c) => c.cardId);
    const [rarities, owned] = await Promise.all([loadRarities(ctx, ids), loadOwned(ctx, uid, ids)]);
    const issues = validateDeck(name, cards, { cards: rarities, owned, deckCount: decks.length, creating: !existing });
    if (issues.length) throw deckValidationError(issues);

    const activate = Boolean(input.makeActive) || Boolean(existing?.isActive) || !decks.some((d) => d.isActive);
    // 1. complete new deck (removed again if its cards fail); 2. becomes active in one UPDATE.
    const deckId = await insertDeckTransitional(ctx, uid, name, cards, activate);
    if (existing) {
      // 3. only now remove the old version (deck_cards cascade).
      try {
        await run(db.from('decks').delete().eq('id', existing.id).eq('user_id', uid));
      } catch (error) {
        log.warn('data', 'saved deck; removing the old version failed', error);
        throw new DataError('server', {
          message: 'The deck was saved, but its old copy could not be removed. Please delete it from the deck list.',
          details: { deckId, oldDeckId: existing.id },
          cause: error,
        });
      }
    }
    return { deckId, isActive: activate };
  }

  async function deleteTransitional(id: string): Promise<DeckDeleteResult> {
    const uid = await ctx.uid();
    const decks = await loadDecksRaw(ctx, uid);
    const target = decks.find((d) => d.id === id);
    if (!target) throw notFound();
    let activeDeckId = decks.find((d) => d.isActive && d.id !== id)?.id ?? null;
    // Switch the active deck first, so a failed delete never leaves the player without one.
    if (target.isActive) activeDeckId = await activateReplacementTransitional(ctx, uid, decks, id);
    await run(db.from('decks').delete().eq('id', id).eq('user_id', uid));
    return { deletedId: id, activeDeckId };
  }

  async function activateTransitional(id: string): Promise<void> {
    const uid = await ctx.uid();
    const deck = (await loadDecksRaw(ctx, uid)).find((d) => d.id === id);
    if (!deck) throw notFound();
    const ids = deck.cards.map((c) => c.cardId);
    const [rarities, owned] = await Promise.all([loadRarities(ctx, ids), loadOwned(ctx, uid, ids)]);
    const issues = validateDeck(deck.name || 'deck', deck.cards, { cards: rarities, owned }).filter((i) => i.code !== 'deck_name_invalid');
    if (issues.length) throw deckValidationError(issues);
    await run(db.from('decks').update({ is_active: true }).eq('id', id).eq('user_id', uid)); // one statement: the trigger clears the others
  }

  return {
    async getMyDecks() {
      return sortDecks(await loadDecksRaw(ctx, await ctx.uid()));
    },

    async saveDeck(input) {
      const name = input.name.trim();
      const cards = normalizeDeckCards(input.cards);
      const quick = quickDeckIssues(name, cards);
      if (quick.length) throw deckValidationError(quick);
      return ctx.caps.prefer(
        'rpc.save_deck',
        'function',
        async () => {
          const r = obj(await ctx.rpc('save_deck', { p_deck_id: input.id, p_name: name, p_cards: cards, p_make_active: Boolean(input.makeActive) }));
          return { deckId: str(r.deckId), isActive: bool(r.isActive) };
        },
        () => saveTransitional(input, name, cards),
      );
    },

    async deleteDeck(id) {
      return ctx.caps.prefer(
        'rpc.delete_deck',
        'function',
        async () => {
          const r = obj(await ctx.rpc('delete_deck', { p_deck_id: id }));
          return { deletedId: str(r.deletedId, id), activeDeckId: strOrNull(r.activeDeckId) };
        },
        () => deleteTransitional(id),
      );
    },

    async setActiveDeck(id) {
      await ctx.caps.prefer(
        'rpc.set_active_deck',
        'function',
        () => ctx.rpc('set_active_deck', { p_deck_id: id }),
        () => activateTransitional(id),
      );
    },
  };
}
