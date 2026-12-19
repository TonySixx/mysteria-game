/**
 * Tests for the review fixes (remake-design/handover/review-data.md) that the reviewer's
 * reproductions (`review.test.tsx`) do not cover, the mutations the delivered suite missed,
 * and the follow-up requests (password reset, pack odds, leaderboard extras, card-back flags).
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResourceCache } from './cache';
import { DataError } from './errors';
import { useResource } from './react/useResource';
import { RESOURCE_KEYS, resources } from './resources';
import { SessionStore } from './session';
import { STARTER_DECK } from './supabase/account';
import { Capabilities } from './supabase/capabilities';
import { FakeSupabase, missingFunction, raise, type FakeReply } from './supabase/fakeSupabase';
import { packOddsFromJson, packFromRow } from './supabase/mappers';
import { createSupabaseServices } from './supabase/services';
import { usernameProblem } from './rules';
import type { CardBackCollection, Deck } from './types';
import { AFTER_MATCH_TAGS, withCache } from './withCache';

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((a) => {
    resolve = a;
  });
  return { promise, resolve };
};
const flush = () => new Promise((r) => setTimeout(r, 0));
const permissionDenied = (fn: string) => raise(`permission denied for function ${fn}`, '42501');

describe('cache consistency', () => {
  it('a load started before clear() never writes, and neither does a token taken before it', async () => {
    const cache = new ResourceCache();
    const slow = deferred<number>();
    const token = cache.token();
    const load = cache.fetch({ key: 'k', load: () => slow.promise });
    cache.clear();
    slow.resolve(1);
    await load;
    expect(cache.read('k').status).toBe('idle');
    expect(cache.set('k', 2, token)).toBe(false);
    expect(cache.read('k').data).toBeUndefined();
  });

  it('a newer write is not overwritten by an older-started load', async () => {
    const cache = new ResourceCache();
    const slow = deferred<number>();
    const load = cache.fetch({ key: 'k', load: () => slow.promise });
    cache.set('k', 2);
    slow.resolve(1);
    await load;
    expect(cache.read('k')).toMatchObject({ data: 2, fetching: false });
  });

  it('a mutation postpones the refresh of its tags until it has answered', async () => {
    const cache = new ResourceCache();
    const gold = vi.fn().mockResolvedValueOnce(300).mockResolvedValue(250);
    const { result } = renderHook(() => useResource({ key: 'gold', load: gold, tags: ['gold'] }, cache));
    await waitFor(() => expect(result.current.data).toBe(300));
    const answer = deferred<void>();
    const mutation = cache.mutation(['gold'], () => answer.promise);
    act(() => cache.invalidate(['gold'])); // e.g. refreshAfterMatch() while the purchase runs
    expect(gold).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer.resolve();
      await mutation;
      await flush();
    });
    expect(gold).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ data: 250, stale: false });
  });

  it('sign-out clears the cache even when the request fails and no SIGNED_OUT event arrives', async () => {
    const fake = new FakeSupabase();
    const base = createSupabaseServices(fake.client, new Capabilities());
    const cache = new ResourceCache();
    const services = withCache({ ...base, auth: { ...base.auth, signOut: () => Promise.reject(new DataError('network')) } }, cache);
    cache.set(RESOURCE_KEYS.gold, 100);
    await expect(services.auth.signOut()).rejects.toBeInstanceOf(DataError);
    expect(cache.read(RESOURCE_KEYS.gold).status).toBe('idle');
  });

  it('dispose() removes the session listener', async () => {
    const fake = new FakeSupabase();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), new ResourceCache());
    await flush();
    services.dispose();
    expect((fake as unknown as { listeners: Set<unknown> }).listeners.size).toBe(0);
  });
});

describe('withCache writes', () => {
  const setup = (routes: ConstructorParameters<typeof FakeSupabase>[0]) => {
    const fake = new FakeSupabase(routes);
    const cache = new ResourceCache();
    return { fake, cache, services: withCache(createSupabaseServices(fake.client, new Capabilities()), cache) };
  };

  it('a claim writes the balance the server returned', async () => {
    const { cache, services } = setup({ 'rpc:claim_challenge': { data: { challengeId: 3, gold: 100, goldBalance: 600, unlockedCardBacks: [] } } });
    cache.set(RESOURCE_KEYS.gold, 500);
    const answer = await services.challenges.claim(3);
    expect(answer.goldBalance).toBe(600);
    expect(cache.read(RESOURCE_KEYS.gold).data).toBe(600);
  });

  it('every claim, every pack purchase and every finished match mark the card-back collection stale', async () => {
    const { cache, services } = setup({
      'rpc:claim_challenge': { data: { challengeId: 3, gold: 100, goldBalance: 600, unlockedCardBacks: [] } },
      'rpc:buy_pack': { data: { packId: 1, cards: [], goldBalance: 500, cardBack: null } },
    });
    const stale = () => cache.read(RESOURCE_KEYS.cardBacks).stale;
    const collection: CardBackCollection = { equippedId: 1, backs: [], available: true, canBuy: true, canEquip: true };
    const fresh = () => cache.fetch({ key: RESOURCE_KEYS.cardBacks, load: async () => collection, tags: ['cardBacks'] }, { force: true });
    await fresh();
    expect(stale()).toBe(false);
    await services.challenges.claim(3); // no back unlocked, but a back's progress may have moved
    expect(stale()).toBe(true);
    await fresh();
    await services.store.buyPack(1);
    expect(stale()).toBe(true);
    expect(AFTER_MATCH_TAGS).toContain('cardBacks');
  });

  it('identical purchases while one is running share it (one pack, one request)', async () => {
    const buy = deferred<FakeReply>();
    const { fake, services } = setup({ 'rpc:buy_pack': () => buy.promise });
    const first = services.store.buyPack(1);
    const second = services.store.buyPack(1);
    expect(second).toBe(first);
    buy.resolve({ data: { packId: 1, cards: [], goldBalance: 10, cardBack: null } });
    await first;
    expect(fake.callsTo('rpc:buy_pack')).toHaveLength(1);
    // Afterwards a new purchase is a new request.
    await services.store.buyPack(1).catch(() => undefined);
    expect(fake.callsTo('rpc:buy_pack')).toHaveLength(2);
  });

  it('deleting a deck removes it from the list before the server answers', async () => {
    const answer = deferred<FakeReply>();
    const { cache, services } = setup({ 'rpc:delete_deck': () => answer.promise });
    const deck = (id: string, isActive: boolean): Deck => ({ id, name: id, isActive, cards: [], createdAt: '', updatedAt: '' });
    cache.set<Deck[]>(RESOURCE_KEYS.decks, [deck('a', true), deck('b', false)]);
    const pending = services.decks.deleteDeck('b');
    await flush();
    expect(cache.read<Deck[]>(RESOURCE_KEYS.decks).data?.map((d) => d.id)).toEqual(['a']);
    answer.resolve({ data: { deletedId: 'b', activeDeckId: 'a' } });
    await pending;
  });
});

describe('capabilities after the lock-down (M1)', () => {
  it('equipping a card back asks the server even when it was remembered as closed', async () => {
    let lockedDown = false;
    const fake = new FakeSupabase({ 'rpc:equip_card_back': () => (lockedDown ? { data: { equippedId: 1 } } : permissionDenied('equip_card_back')) });
    const s = createSupabaseServices(fake.client, new Capabilities());
    await s.cosmetics.equipCardBack(1); // before b20: the no-op default
    lockedDown = true;
    await s.cosmetics.equipCardBack(1);
    expect(fake.callsTo('rpc:equip_card_back')).toHaveLength(2);
  });

  it('a claim whose 1.x write is refused switches to claim_challenge at once', async () => {
    let lockedDown = false;
    const fake = new FakeSupabase({
      'rpc:claim_challenge': () => (lockedDown ? { data: { challengeId: 3, gold: 100, goldBalance: 700, unlockedCardBacks: [] } } : permissionDenied('claim_challenge')),
      'update:player_challenges': () => (lockedDown ? raise('permission denied for table player_challenges', '42501') : { data: [{ challenge_id: 3, challenge: { reward_gold: 100, reset_period: 'daily' } }] }),
      'rpc:award_challenge_completion': { data: null },
      'select:player_currency': { data: [{ gold_amount: 600 }] },
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect((await s.challenges.claim(3)).goldBalance).toBe(600);
    lockedDown = true;
    expect((await s.challenges.claim(3)).goldBalance).toBe(700);
  });

  it('reads switch too (get_player_challenges revoked → get_my_challenges)', async () => {
    let lockedDown = false;
    const fake = new FakeSupabase({
      'rpc:get_my_challenges': () => (lockedDown ? { data: { challenges: [], resetsAt: null } } : missingFunction('get_my_challenges')),
      'rpc:get_player_challenges': () => (lockedDown ? permissionDenied('get_player_challenges') : { data: [] }),
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    await s.challenges.getMyChallenges();
    lockedDown = true;
    await s.challenges.getMyChallenges();
    expect(fake.callsTo('rpc:get_my_challenges')).toHaveLength(2);
  });
});

describe('features and card-back flags (L6)', () => {
  it('never probes buy / equip with a failing call; a 2.0 card-back schema means open (QA D2)', async () => {
    const fake = new FakeSupabase({
      'rpc:get_my_card_backs': { data: { equippedId: 1, backs: [{ id: 1, slug: 'sanctum-seal', owned: true }] } },
      'rpc:check_username': { data: { username: 'probe', available: true, problem: null } },
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(await s.features.getFeatures()).toEqual({ buyPacks: true, claimChallenges: true, buyCardBacks: true, equipCardBacks: true, changeUsername: true });
    expect(await s.cosmetics.getMyCardBacks()).toMatchObject<Partial<CardBackCollection>>({ available: true, canBuy: true, canEquip: true });
    expect(fake.callsTo('rpc:buy_card_back')).toHaveLength(0);
    expect(fake.callsTo('rpc:equip_card_back')).toHaveLength(0);
  });

  it('a network failure is not taken for "closed"', async () => {
    const fake = new FakeSupabase({ 'rpc:get_my_card_backs': { error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 } });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect((await s.features.getFeatures().catch((e: DataError) => e)) as DataError).toMatchObject({ code: 'network' });
  });

  it('a real call refused before the lock-down closes the action; a 1.x backend has none', async () => {
    const fake = new FakeSupabase({
      'rpc:get_my_card_backs': { data: { equippedId: 1, backs: [{ id: 1, slug: 'sanctum-seal', owned: true }] } },
      'rpc:buy_card_back': permissionDenied('buy_card_back'),
      'rpc:check_username': { data: { username: 'probe', available: true, problem: null } },
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    await expect(s.cosmetics.buyCardBack(2)).rejects.toMatchObject({ code: 'unavailable' });
    expect(await s.cosmetics.getMyCardBacks()).toMatchObject<Partial<CardBackCollection>>({ available: true, canBuy: false, canEquip: true });
    expect(await s.features.getFeatures()).toMatchObject({ buyCardBacks: false, equipCardBacks: true });
    const old = createSupabaseServices(new FakeSupabase().client, new Capabilities());
    expect(await old.cosmetics.getMyCardBacks()).toMatchObject({ available: false, canBuy: false, canEquip: false });
    expect(await old.features.getFeatures()).toMatchObject({ buyCardBacks: false, equipCardBacks: false });
  });

  it('legalRecord follows ensure_my_profile', async () => {
    const fake = new FakeSupabase({ 'select:profiles': { data: [{ id: 'user-1', username: 'Merlin' }] }, 'select:player_currency': { data: [] } });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(s.features.legalRecord()).toBe('unknown');
    await s.profile.getMyAccount();
    expect(s.features.legalRecord()).toBe('metadata');
  });
});

describe('password reset', () => {
  it('sends the e-mail with the reset page as redirect', async () => {
    const fake = new FakeSupabase();
    const s = createSupabaseServices(fake.client, new Capabilities());
    await s.auth.requestPasswordReset(' player@example.com ');
    expect(fake.callsTo('auth:resetPassword')[0].args).toEqual({ email: 'player@example.com', redirectTo: `${window.location.origin}/reset-password?step=new` });
  });

  it('never reveals whether an account exists; surfaces rate limits and network failures', async () => {
    const reply = (error: Record<string, unknown>) => createSupabaseServices(new FakeSupabase({}, { replies: { resetPassword: { error } } }).client, new Capabilities());
    await expect(reply({ name: 'AuthApiError', status: 400, code: 'user_not_found', message: 'User not found' }).auth.requestPasswordReset('a@example.com')).resolves.toBeUndefined();
    await expect(reply({ name: 'AuthApiError', status: 429, code: 'over_email_send_rate_limit', message: 'rate limit' }).auth.requestPasswordReset('a@example.com')).rejects.toMatchObject({ code: 'rateLimited' });
    await expect(reply({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }).auth.requestPasswordReset('a@example.com')).rejects.toMatchObject({ code: 'network' });
    await expect(reply({}).auth.requestPasswordReset('not-an-address')).rejects.toMatchObject({ code: 'invalidEmail' });
  });

  it('sets the new password; weak, same and expired-link answers are presentable', async () => {
    const fake = new FakeSupabase();
    const s = createSupabaseServices(fake.client, new Capabilities());
    await s.auth.updatePassword('new-secret');
    expect(fake.callsTo('auth:updateUser')[0].args).toEqual({ password: 'new-secret' });
    await expect(s.auth.updatePassword('123')).rejects.toMatchObject({ code: 'weakPassword', message: 'Password must be at least 6 characters long.' });
    const answer = (error: Record<string, unknown>) => createSupabaseServices(new FakeSupabase({}, { replies: { updateUser: { error } } }).client, new Capabilities()).auth.updatePassword('new-secret');
    await expect(answer({ name: 'AuthApiError', status: 422, code: 'same_password', message: 'New password should be different from the old password.' })).rejects.toMatchObject({ code: 'validation' });
    await expect(answer({ name: 'AuthWeakPasswordError', status: 422, code: 'weak_password', message: 'Password should be at least 8 characters.' })).rejects.toMatchObject({ code: 'weakPassword', message: 'Password should be at least 8 characters.' });
    await expect(answer({ name: 'AuthSessionMissingError', status: 400, message: 'Auth session missing!' })).rejects.toMatchObject({ code: 'unauthenticated', message: 'This password-reset link has expired. Please request a new one.' });
  });

  it('a recovery session is its own event and keeps the session store in "recovery" until the password is set', async () => {
    const fake = new FakeSupabase();
    const s = createSupabaseServices(fake.client, new Capabilities());
    const events: string[] = [];
    s.auth.onSessionChange((_session, event) => events.push(event));
    const store = new SessionStore(s.auth);
    store.subscribe(() => undefined);
    await flush();
    fake.emit('PASSWORD_RECOVERY');
    expect(store.get()).toMatchObject({ recovery: true });
    expect(events).toContain('passwordRecovery');
    await s.auth.updatePassword('new-secret');
    expect(store.get().recovery).toBe(false);
  });
});

describe('store, leaderboard and deck extras', () => {
  it('pack odds come from rarity_distribution; odd shapes give null, never an error', () => {
    expect(packOddsFromJson({ common: 60, uncommon: 25, rare: 7, epic: 5, legendary: 3 })).toEqual({ weights: { common: 60, uncommon: 25, rare: 7, epic: 5, legendary: 3 }, total: 100 });
    expect(packOddsFromJson('{"rare": 1, "epic": 0}')).toEqual({ weights: { rare: 1, epic: 0 }, total: 1 });
    for (const odd of [null, undefined, 'x', [], { mythic: 1 }, { common: -1 }, { common: '5' }, { common: 0 }]) expect(packOddsFromJson(odd)).toBeNull();
    expect(packFromRow({ id: 1, name: 'Basic Pack', price: 100, image: 'basic_pack', rarity_distribution: { common: 1 } })).toMatchObject({ image: 'basic_pack', cardCount: 3, guaranteed: null, odds: { total: 1 } });
    expect(packFromRow({ id: 2, card_count: 5, guaranteed_rarity: 'epic' })).toMatchObject({ cardCount: 5, guaranteed: 'epic', odds: null });
  });

  it('the leaderboard view gives hero, card back and my own row with the server position', async () => {
    const row = (id: string, position: number) => ({ id, username: id, rank: 1000, wins: 1, losses: 1, draws: 0, total_games: 2, hero_id: 4, card_back_id: 7, win_rate: null, rank_position: position, wins_position: position, win_rate_position: null });
    const fake = new FakeSupabase({
      'select:leaderboard': (call) => (call.options?.head ? { count: 500 } : call.single ? { data: [row('user-1', 321)] } : { data: [row('top', 1)] }),
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    const page = await s.leaderboard.getLeaderboard({ sort: 'rank' });
    expect(page.entries[0]).toMatchObject({ heroId: 4, cardBackId: 7, isMe: false });
    expect(page.me).toMatchObject({ position: 321, isMe: true });
  });

  it('the Starter Deck is the a20 list (starter_deck_cards)', () => {
    expect(STARTER_DECK.map((c) => c.cardId)).toEqual([5, 2, 15, 38, 8, 3, 32, 39, 10, 9, 11, 1, 45, 7, 4]);
    expect(STARTER_DECK.every((c) => c.quantity === 2)).toBe(true);
  });

  it('resources expose features', () => {
    expect(resources(createSupabaseServices(new FakeSupabase().client)).features().key).toBe(RESOURCE_KEYS.features);
  });
});

describe('2.0 backend shapes (BACKEND-DESIGN §7.2)', () => {
  const game = {
    gameId: 'g-1',
    playedAt: '2026-12-19T18:02:11.5+00:00',
    mode: 'pvp',
    aiDifficulty: null,
    opponentId: 'user-2',
    opponentUsername: 'Trinity',
    opponentHeroId: 1,
    heroId: 6,
    result: 'win',
    endReason: 'surrender',
    turns: 3,
    durationSeconds: 300,
    rankBefore: 1025,
    rankAfter: 1025,
    rankDelta: 0,
    gold: 0,
    countsForStats: false,
    countsForRewards: false,
    rewardBlockedReason: 'opponent_left_early',
    excludedReason: 'short_game',
    unlockedCardBacks: [{ id: 9, slug: 'crown-of-the-sanctum', name: 'Crown of the Sanctum', rarity: 'legendary' }],
  };

  it('match history comes from get_my_match_history with every field, 1-based pages, size capped at 50', async () => {
    const fake = new FakeSupabase({ 'rpc:get_my_match_history': { data: { page: 2, size: 50, total: 51, games: [game, { ...game, gameId: 'g-2', mode: 'ai', aiDifficulty: 'hard', opponentId: null, opponentUsername: null, opponentHeroId: null, result: 'draw' }] } } }, { user: { id: 'user-1' } });
    const s = createSupabaseServices(fake.client, new Capabilities());
    const page = await s.profile.getMatchHistory(1, 80);
    expect(fake.callsTo('rpc:get_my_match_history')[0].args).toEqual({ p_page: 2, p_size: 50 });
    expect(page).toMatchObject({ total: 51, hasMore: false });
    expect(page.items[0]).toEqual({
      id: 'g-1',
      createdAt: game.playedAt,
      opponentName: 'Trinity',
      result: 'win',
      won: true,
      durationSeconds: 300,
      endReason: 'surrender',
      turns: 3,
      mode: 'pvp',
      aiDifficulty: null,
      opponentId: 'user-2',
      opponentHeroId: 1,
      heroId: 6,
      rankBefore: 1025,
      rankAfter: 1025,
      rankDelta: 0,
      gold: 0,
      countsForStats: false,
      countsForRewards: false,
      rewardBlockedReason: 'opponent_left_early',
      excludedReason: 'short_game',
      unlockedCardBacks: [{ id: 9, slug: 'crown-of-the-sanctum', name: 'Crown of the Sanctum', rarity: 'legendary' }],
    });
    expect(page.items[1]).toMatchObject({ mode: 'ai', aiDifficulty: 'hard', opponentName: null, result: 'draw', won: false });
    expect(fake.callsTo('select:game_history')).toHaveLength(0);
  });

  it('match history falls back to the 1.x game_history read without the RPC', async () => {
    const fake = new FakeSupabase({ 'select:game_history': { data: [], count: 0 } }, { user: { id: 'user-1' } });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(await s.profile.getMatchHistory(0, 20)).toEqual({ items: [], total: 0, hasMore: false });
    expect(fake.callsTo('rpc:get_my_match_history')).toHaveLength(1);
  });

  it('reserved names follow username_problem() exactly (BACKEND-DESIGN §8 test cases)', () => {
    const reserved = ['admin', 'Admin1', 'Moderator1', 'Mod_2', 'Mysteria1', 'A_I', 'AI1', 'Bot99', 'Nyx-the-Seer', 'Sister_Maren', 'Ragna_Ironfist', 'Admin_Bob', 'Admin1-Bob', 'Mysteria_Team', 'Official-News', 'administrator_x'];
    const allowed = ['Badminton', 'Nyxie', 'Robot_Wars', '12345', 'Ai-Lin', 'cool-ai', 'AI_Player', 'Kaiser', 'Bob_Admin', 'Supporter', 'Modest', 'Botanist'];
    for (const name of reserved) expect(usernameProblem(name), name).toBe('reserved');
    for (const name of allowed) expect(usernameProblem(name), name).toBeNull();
    // The character rule comes first (rule order 1-4).
    expect(usernameProblem('_moderator_')).toBe('invalid_characters');
  });

  it('maps the new store errors', async () => {
    const fake = new FakeSupabase({ 'rpc:buy_pack': raise('pack_unavailable') }, { user: { id: 'user-1' } });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(await s.store.buyPack(1).catch((e: DataError) => e)).toMatchObject({ code: 'unavailable', message: expect.stringMatching(/no gold was taken/i) });
    const limit = new FakeSupabase({ 'rpc:claim_challenge': raise('gold_limit') }, { user: { id: 'user-1' } });
    expect(await createSupabaseServices(limit.client, new Capabilities()).challenges.claim(3).catch((e: DataError) => e)).toMatchObject({ code: 'conflict' });
  });
});
