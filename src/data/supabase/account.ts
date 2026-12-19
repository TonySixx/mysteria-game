/**
 * Account completion: profile, gold, legal status and the Starter Deck.
 * 2.0: `ensure_my_profile()` (BACKEND-DESIGN §7.2) does all of it on the server.
 * TRANSITIONAL (before migrations a20/a40): read the profile; if it is missing (failed sign-up),
 * create it with the 1.x `create_profile` RPC (whose triggers add 500 gold and the starter
 * cards) and add the Starter Deck with the same card list as the server's `starter_deck_cards()`.
 */
import { log } from '../../core/log';
import { DataError } from '../errors';
import { usernameProblem, USERNAME_MAX, validateDeck } from '../rules';
import type { Account, CardDef, Deck, DeckCard } from '../types';
import type { DataContext } from './context';
import { deckFromRow, legalFromJson, profileFromJson, profileFromRow, rarityOf } from './mappers';
import { bool, num, obj, rows, run, SupabaseFailure, type Row } from './raw';

/** `public.starter_deck_cards()` of migration a20: 15 cards × 2, all from the sign-up collection. */
export const STARTER_DECK: readonly DeckCard[] = Object.freeze(
  [5, 2, 15, 38, 8, 3, 32, 39, 10, 9, 11, 1, 45, 7, 4].map((cardId) => Object.freeze({ cardId, quantity: 2 })),
);
export const STARTER_DECK_NAME = 'Starter Deck';
export const INITIAL_RANK = 1000;

export async function loadAccount(ctx: DataContext): Promise<Account> {
  return ctx.caps.prefer(
    'rpc.ensure_my_profile',
    'function',
    async () => {
      const r = obj(await ctx.rpc('ensure_my_profile'));
      return {
        profile: profileFromJson(obj(r.profile)),
        gold: num(r.gold),
        legal: legalFromJson(r.legal),
        created: bool(r.created),
        usernameAdjusted: bool(r.usernameAdjusted),
      };
    },
    () => loadAccountTransitional(ctx),
  );
}

/** A username the 1.x `create_profile` accepts and that follows the 2.0 rules where possible. */
function fallbackUsername(requested: unknown, attempt: number): string {
  const base = typeof requested === 'string' && usernameProblem(requested) === null ? requested : 'player';
  if (attempt === 0) return base;
  const suffix = `_${Math.floor(1000 + Math.random() * 9000)}`;
  return `${base.slice(0, USERNAME_MAX - suffix.length)}${suffix}`;
}

async function loadAccountTransitional(ctx: DataContext): Promise<Account> {
  const user = await ctx.user();
  let row = await run<Row | null>(ctx.db.from('profiles').select('*').eq('id', user.id).maybeSingle());
  let created = false;
  let usernameAdjusted = false;
  if (!row) {
    // TRANSITIONAL: a sign-up whose profile was not created (1.x flow failed half-way, or a 2.0
    // sign-up before migration a40). `create_profile` is the 1.x RPC; it goes away with b20.
    const requested = (user.user_metadata ?? {}).username;
    for (let attempt = 0; attempt < 3 && !row; attempt += 1) {
      const username = fallbackUsername(requested, attempt);
      try {
        const createdRows = rows(await ctx.rpc('create_profile', { user_id: user.id, user_username: username, initial_rank: INITIAL_RANK }));
        row = createdRows[0] ?? (await run<Row | null>(ctx.db.from('profiles').select('*').eq('id', user.id).maybeSingle()));
        usernameAdjusted = username !== requested;
        created = true;
      } catch (error) {
        if (!(error instanceof SupabaseFailure && error.raw.code === '23505')) throw error;
        // Either the name is taken, or another load of this account created the profile
        // meanwhile (review L3: sign-up and the menu at once) — then use that one.
        row = await run<Row | null>(ctx.db.from('profiles').select('*').eq('id', user.id).maybeSingle());
        if (row) break;
        if (attempt === 2) throw error;
      }
    }
    if (!row) throw new DataError('server', { message: 'Your account could not be set up. Please try again in a moment.' });
    // Only the call that created the profile adds the Starter Deck (no second copy).
    if (created) await ensureActiveDeckTransitional(ctx, user.id);
  }
  const profile = profileFromRow(row ?? {});
  const wallet = await run<Row | null>(ctx.db.from('player_currency').select('gold_amount').eq('player_id', user.id).maybeSingle());
  return { profile, gold: num(wallet?.gold_amount), legal: null, created, usernameAdjusted };
}

export async function loadOwned(ctx: DataContext, uid: string, cardIds?: readonly number[]): Promise<Map<number, number>> {
  let query = ctx.db.from('player_cards').select('card_id, quantity').eq('player_id', uid);
  if (cardIds) query = query.in('card_id', [...cardIds]);
  const owned = new Map<number, number>();
  for (const r of rows(await run(query))) owned.set(num(r.card_id), num(r.quantity));
  return owned;
}

export type CardRarities = Pick<CardDef, 'id' | 'rarity'>[];

export async function loadRarities(ctx: DataContext, cardIds: readonly number[]): Promise<CardRarities> {
  if (cardIds.length === 0) return [];
  return rows(await run(ctx.db.from('cards').select('id, rarity').in('id', [...cardIds]))).map((r) => ({ id: num(r.id), rarity: rarityOf(r.rarity) }));
}

export async function loadDecksRaw(ctx: DataContext, uid: string): Promise<Deck[]> {
  return rows(await run(ctx.db.from('decks').select('id, name, is_active, created_at, updated_at, deck_cards(card_id, quantity)').eq('user_id', uid))).map(deckFromRow);
}

/** Creates a deck with its cards (TRANSITIONAL table writes); removes the deck again if the cards fail. */
export async function insertDeckTransitional(ctx: DataContext, uid: string, name: string, cards: readonly DeckCard[], active: boolean): Promise<string> {
  const deck = obj(await run(ctx.db.from('decks').insert({ user_id: uid, name, is_active: false }).select('id').single()));
  const deckId = String(deck.id);
  try {
    if (cards.length) await run(ctx.db.from('deck_cards').insert(cards.map((c) => ({ deck_id: deckId, card_id: c.cardId, quantity: c.quantity }))));
    if (active) await run(ctx.db.from('decks').update({ is_active: true }).eq('id', deckId).eq('user_id', uid)); // trigger deactivates the others
  } catch (error) {
    await run(ctx.db.from('decks').delete().eq('id', deckId).eq('user_id', uid)).catch((cleanup: unknown) => log.warn('data', 'could not remove a half-created deck', cleanup));
    throw error;
  }
  return deckId;
}

/** A deck the server would accept for play (`deck_problem IS NULL`). */
export function isPlayable(deck: Deck, cards: CardRarities, owned: ReadonlyMap<number, number>): boolean {
  return validateDeck(deck.name || 'deck', deck.cards, { cards, owned }).length === 0;
}

const newestFirst = (a: Deck, b: Deck) => (Date.parse(b.updatedAt ?? b.createdAt ?? '') || 0) - (Date.parse(a.updatedAt ?? a.createdAt ?? '') || 0);

/**
 * TRANSITIONAL copy of the server's `ensure_active_deck`: activate the newest playable deck
 * (other than `excludeId`), else create the Starter Deck. One UPDATE / INSERT each, so the
 * player is never left without an active deck half-way. Returns the active deck id, or `null`
 * when nothing could be activated (old account without the starter cards).
 */
export async function activateReplacementTransitional(ctx: DataContext, uid: string, decks: readonly Deck[], excludeId: string | null): Promise<string | null> {
  const candidates = decks.filter((d) => d.id !== excludeId);
  const ids = [...new Set(candidates.flatMap((d) => d.cards.map((c) => c.cardId)).concat(STARTER_DECK.map((c) => c.cardId)))];
  const [cards, owned] = await Promise.all([loadRarities(ctx, ids), loadOwned(ctx, uid)]);
  const newest = [...candidates].sort(newestFirst).find((d) => isPlayable(d, cards, owned));
  if (newest) {
    await run(ctx.db.from('decks').update({ is_active: true }).eq('id', newest.id).eq('user_id', uid)); // trigger deactivates the others
    return newest.id;
  }
  const missing = STARTER_DECK.filter((c) => (owned.get(c.cardId) ?? 0) < c.quantity);
  if (missing.length) {
    // Accounts older than the starter-cards trigger: the server tops them up (a20); the 1.x
    // database lets no client do that, so they build their own deck until the migration runs.
    log.warn('data', 'Starter Deck not created: starter cards missing', missing.map((c) => c.cardId));
    return null;
  }
  return insertDeckTransitional(ctx, uid, STARTER_DECK_NAME, STARTER_DECK, true);
}

/** Every player has one active deck (2.0 invariant), kept on the 1.x schema. */
export async function ensureActiveDeckTransitional(ctx: DataContext, uid: string): Promise<string | null> {
  const decks = await loadDecksRaw(ctx, uid);
  return decks.find((d) => d.isActive)?.id ?? activateReplacementTransitional(ctx, uid, decks, null);
}
