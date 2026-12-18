/**
 * Supabase implementations of the service interfaces: today's 1.x queries and RPCs behind the
 * 2.0 boundary. Owner: WP-DATA. Each TRANSITIONAL write moves to the SECURITY-AUDIT §4.4 RPC
 * once it exists (Phase 2); screens do not change.
 */
import type { Session as SupabaseSession, SupabaseClient } from '@supabase/supabase-js';
import { RARITIES, type CardType, type Rarity } from '../../domain/types';
import type { Services } from '../services';
import type { CardDef, Challenge, LegalConsent, Profile, Session } from '../types';
import { supabase } from './client';

type Row = Record<string, unknown>;

const num = (v: unknown, d = 0) => (typeof v === 'number' ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);

function rarity(v: unknown): Rarity | null {
  const s = str(v).toLowerCase();
  return (RARITIES as readonly string[]).includes(s) ? (s as Rarity) : null;
}

export function cardFromRow(r: Row): CardDef {
  const type = str(r.type);
  return {
    id: num(r.id),
    name: str(r.name),
    type: (type === 'unit' || type === 'secret' ? type : 'spell') as CardType,
    rarity: rarity(r.rarity),
    manaCost: num(r.mana_cost),
    attack: typeof r.attack === 'number' ? r.attack : null,
    health: typeof r.health === 'number' ? r.health : null,
    effect: str(r.effect),
    image: str(r.image),
  };
}

function profileFromRow(r: Row): Profile {
  return {
    id: str(r.id),
    username: str(r.username),
    rank: num(r.rank),
    wins: num(r.wins),
    losses: num(r.losses),
    totalGames: num(r.total_games),
    heroId: typeof r.hero_id === 'number' ? r.hero_id : null,
    cardBackId: typeof r.card_back_id === 'number' ? r.card_back_id : null,
  };
}

function challengeFromRow(r: Row): Challenge {
  return {
    id: num(r.id),
    name: str(r.name),
    description: str(r.description),
    rewardGold: num(r.reward_gold),
    conditionType: str(r.condition_type),
    conditionValue: num(r.condition_value),
    resetPeriod: typeof r.reset_period === 'string' ? r.reset_period : null,
  };
}

function sessionFrom(s: SupabaseSession | null): Session | null {
  if (!s) return null;
  const meta = (s.user.user_metadata ?? {}) as Row;
  const legal = (meta.legal ?? {}) as Row;
  return {
    userId: s.user.id,
    accessToken: s.access_token,
    acceptedTermsVersion: typeof legal.terms_version === 'string' ? legal.terms_version : null,
    privacyVersionSeen: typeof meta.privacy_version_seen === 'string' ? meta.privacy_version_seen : null,
  };
}

function legalRecord(consent: LegalConsent, source: 'registration' | 'login_prompt') {
  return {
    legal: {
      terms_version: consent.termsVersion,
      privacy_version: consent.privacyVersion,
      age_confirmed: consent.ageConfirmed,
      accepted_at: new Date().toISOString(),
      source,
    },
    privacy_version_seen: consent.privacyVersion,
  };
}

async function must<R extends { data: unknown; error: unknown }>(promise: PromiseLike<R>): Promise<NonNullable<R['data']>> {
  const { data, error } = await promise;
  if (error) throw error instanceof Error ? error : new Error(String((error as { message?: string }).message ?? error));
  return data as NonNullable<R['data']>;
}

async function userId(db: SupabaseClient): Promise<string> {
  const { data } = await db.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

export function createSupabaseServices(db: SupabaseClient = supabase()): Services {
  return {
    auth: {
      async getSession() {
        const { data } = await db.auth.getSession();
        return sessionFrom(data.session);
      },
      onSessionChange(listener) {
        const { data } = db.auth.onAuthStateChange((_event, session) => listener(sessionFrom(session)));
        return () => data.subscription.unsubscribe();
      },
      async signIn(email, password) {
        const data = await must(db.auth.signInWithPassword({ email, password }));
        const session = sessionFrom(data.session);
        if (!session) throw new Error('Sign-in returned no session');
        return session;
      },
      async signUp({ email, password, username, consent }) {
        // TRANSITIONAL: 1.x also calls RPC `create_profile`; 2.0 relies on the `handle_new_user`
        // trigger (SECURITY-AUDIT §4.6) and keeps that call only until the trigger is live.
        const data = await must(db.auth.signUp({ email, password, options: { data: { username, ...legalRecord(consent, 'registration') } } }));
        return sessionFrom(data.session);
      },
      async acceptLegal(consent) {
        await must(db.auth.updateUser({ data: legalRecord(consent, 'login_prompt') }));
        await must(db.auth.refreshSession());
      },
      async markPrivacySeen(version) {
        await must(db.auth.updateUser({ data: { privacy_version_seen: version } }));
      },
      async signOut() {
        await db.auth.signOut();
      },
    },

    profile: {
      async getMyProfile() {
        const id = await userId(db);
        return profileFromRow(await must(db.from('profiles').select('*').eq('id', id).single()));
      },
      async getMatchHistory(page, pageSize) {
        const id = await userId(db);
        const from = page * pageSize;
        const { data, error, count } = await db
          .from('game_history')
          .select('id, created_at, player_id, opponent_id, winner_id, game_duration, player:profiles!game_history_player_id_fkey(username), opponent:profiles!game_history_opponent_id_fkey(username)', { count: 'exact' })
          .or(`player_id.eq.${id},opponent_id.eq.${id}`)
          .order('created_at', { ascending: false })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        const rows = (data ?? []) as Row[];
        const items = rows.map((r) => {
          const iAmPlayer = r.player_id === id;
          const other = (iAmPlayer ? r.opponent : r.player) as Row | null;
          return {
            id: String(r.id),
            createdAt: str(r.created_at),
            opponentName: other ? str(other.username) : null,
            won: r.winner_id === id,
            durationSeconds: typeof r.game_duration === 'number' ? r.game_duration : null,
          };
        });
        const total = count ?? items.length;
        return { items, total, hasMore: from + items.length < total };
      },
      async setHero(heroId) {
        const id = await userId(db);
        await must(db.from('profiles').update({ hero_id: heroId }).eq('id', id)); // TRANSITIONAL
      },
    },

    catalog: {
      async getCards() {
        return ((await must(db.from('cards').select('*').order('mana_cost').order('name'))) as Row[]).map(cardFromRow);
      },
      async getHeroes() {
        return ((await must(db.from('heroes').select('*'))) as Row[]).map((r) => ({
          id: num(r.id),
          name: str(r.name),
          image: str(r.image),
          health: num(r.health, 30),
          abilityName: str(r.ability_name),
          abilityDescription: str(r.ability_description),
          abilityCost: num(r.ability_cost),
        }));
      },
      async getPacks() {
        return ((await must(db.from('card_packs').select('*'))) as Row[]).map((r) => ({
          id: num(r.id),
          name: str(r.name),
          description: str(r.description),
          price: num(r.price),
          image: str(r.image),
        }));
      },
      async getChallenges() {
        return ((await must(db.from('challenges').select('*'))) as Row[]).map(challengeFromRow);
      },
    },

    collection: {
      async getMyCards() {
        const id = await userId(db);
        const rows = (await must(db.from('player_cards').select('quantity, card:cards(*)').eq('player_id', id))) as Row[];
        return rows.filter((r) => r.card).map((r) => ({ card: cardFromRow(r.card as Row), quantity: num(r.quantity) }));
      },
      async getMyGold() {
        const id = await userId(db);
        const row = (await must(db.from('player_currency').select('gold_amount').eq('player_id', id).maybeSingle())) as Row | null;
        return num(row?.gold_amount);
      },
    },

    decks: {
      async getMyDecks() {
        const id = await userId(db);
        const rows = (await must(db.from('decks').select('id, name, is_active, deck_cards(card_id, quantity)').eq('user_id', id))) as Row[];
        return rows.map((r) => ({
          id: String(r.id),
          name: str(r.name),
          isActive: Boolean(r.is_active),
          cards: ((r.deck_cards as Row[]) ?? []).map((c) => ({ cardId: num(c.card_id), quantity: num(c.quantity) })),
        }));
      },
      async saveDeck({ id, name, cards }) {
        // TRANSITIONAL (non-atomic table writes, like 1.x) until RPC `save_deck` exists.
        const owner = await userId(db);
        let deckId = id;
        if (deckId) await must(db.from('decks').update({ name }).eq('id', deckId));
        else deckId = String(((await must(db.from('decks').insert({ user_id: owner, name }).select('id').single())) as Row).id);
        await must(db.from('deck_cards').delete().eq('deck_id', deckId));
        if (cards.length) await must(db.from('deck_cards').insert(cards.map((c) => ({ deck_id: deckId, card_id: c.cardId, quantity: c.quantity }))));
        return deckId;
      },
      async deleteDeck(id) {
        await must(db.from('decks').delete().eq('id', id)); // TRANSITIONAL
      },
      async setActiveDeck(id) {
        const owner = await userId(db); // TRANSITIONAL until RPC `set_active_deck`
        await must(db.from('decks').update({ is_active: false }).eq('user_id', owner));
        await must(db.from('decks').update({ is_active: true }).eq('id', id));
      },
    },

    store: {
      async buyPack(packId) {
        const id = await userId(db); // TRANSITIONAL: RPC still takes the user id (§4.4 `buy_pack` will not)
        let data: unknown = await must(db.rpc('purchase_card_pack', { p_pack_id: packId, p_user_id: id }));
        if (typeof data === 'string') data = JSON.parse(data);
        return ((data as Row[]) ?? []).map(cardFromRow);
      },
    },

    challenges: {
      async getMyChallenges() {
        const id = await userId(db);
        const rows = (await must(db.rpc('get_player_challenges', { p_player_id: id }))) as Row[];
        return (rows ?? []).map((r) => ({
          challenge: {
            id: num(r.challenge_id),
            name: str(r.challenge_name),
            description: str(r.challenge_description),
            rewardGold: num(r.challenge_reward),
            conditionType: str(r.challenge_condition_type),
            conditionValue: num(r.challenge_condition_value),
            resetPeriod: typeof r.challenge_reset_period === 'string' ? r.challenge_reset_period : null,
          },
          progress: num(r.progress),
          completed: Boolean(r.completed),
          rewardClaimed: Boolean(r.reward_claimed),
        }));
      },
      async accept(challengeId) {
        const id = await userId(db); // TRANSITIONAL until RPC `accept_challenge`
        await must(db.from('player_challenges').insert({ player_id: id, challenge_id: challengeId, progress: 0, completed: false }));
      },
      async claim(challengeId) {
        const id = await userId(db); // TRANSITIONAL until RPC `claim_challenge`
        const reward = await must(db.rpc('award_challenge_completion', { p_player_id: id, p_challenge_id: challengeId }));
        return num(reward);
      },
    },

    leaderboard: {
      async getTop(sort) {
        const column = sort === 'wins' ? 'wins' : 'rank';
        const limit = sort === 'winRate' ? 500 : 100;
        const rows = (await must(db.from('profiles').select('username, rank, wins, losses, total_games').order(column, { ascending: false }).limit(limit))) as Row[];
        const entries = rows.map((r) => {
          const totalGames = num(r.total_games);
          return { username: str(r.username), rank: num(r.rank), wins: num(r.wins), losses: num(r.losses), totalGames, winRate: totalGames ? num(r.wins) / totalGames : 0 };
        });
        if (sort === 'winRate') entries.sort((a, b) => b.winRate - a.winRate);
        return entries.slice(0, 100);
      },
    },

    cosmetics: {
      // Until Phase 2 adds card_backs / player_card_backs, everyone owns the classic back.
      async getCardBacks() {
        return [{ id: 1, slug: 'classic', name: 'Classic', rarity: 'common', unlock: 'default', priceGold: null, requirement: null }];
      },
      async getMyCardBacks() {
        return [1];
      },
      async equipCardBack() {
        // no-op until RPC `equip_card_back`
      },
      async buyCardBack() {
        throw new Error('Card backs are not available yet');
      },
    },
  };
}
