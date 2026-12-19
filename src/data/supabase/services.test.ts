import { describe, expect, it } from 'vitest';
import { DataError } from '../errors';
import type { DeckCard } from '../types';
import { STARTER_DECK } from './account';
import { Capabilities } from './capabilities';
import { FakeSupabase, missingTable, raise, type FakeAuthOptions, type FakeCall, type FakeRoute } from './fakeSupabase';
import { createSupabaseServices } from './services';
import { TRANSITIONAL_PATHS } from './transitional';

const UID = 'user-1';

function setup(routes: Record<string, FakeRoute> = {}, auth?: FakeAuthOptions) {
  const fake = new FakeSupabase(routes, auth);
  const caps = new Capabilities();
  return { fake, caps, s: createSupabaseServices(fake.client, caps) };
}

const card = (id: number, rarity = 'common', extra: Record<string, unknown> = {}) => ({
  id,
  name: `Card ${id}`,
  type: 'unit',
  rarity,
  mana_cost: id % 10,
  attack: 1,
  health: 2,
  effect: '',
  image: `card${id}`,
  ...extra,
});

/** 15 different cards × 2 = 30. */
const deck30 = (start = 1): DeckCard[] => Array.from({ length: 15 }, (_, i) => ({ cardId: start + i, quantity: 2 }));
const ownedRows = (cards: readonly DeckCard[], extra = 0) => cards.map((c) => ({ card_id: c.cardId, quantity: c.quantity + extra }));
const rarityRows = (cards: readonly DeckCard[]) => cards.map((c) => ({ id: c.cardId, rarity: 'common' }));

async function rejection(promise: Promise<unknown>): Promise<DataError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DataError);
    return error as DataError;
  }
  throw new Error('expected a rejection');
}

const filter = (call: FakeCall, op: string, column: string) => call.filters.find((f) => f[0] === op && f[1] === column)?.[2];

// ---------------------------------------------------------------------------------------------

describe('auth', () => {
  it('maps the stored session and its legal metadata', async () => {
    const { s } = setup({}, { user: { id: UID, email: 'a@example.com', user_metadata: { username: 'Merlin', legal: { terms_version: '1.0' }, privacy_version_seen: '1.0' } } });
    expect(await s.auth.getSession()).toMatchObject({ userId: UID, email: 'a@example.com', username: 'Merlin', accessToken: `token-${UID}`, acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' });
  });

  it('turns wrong credentials into a presentable error', async () => {
    const { s } = setup({}, { replies: { signIn: { error: { name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } } } });
    const error = await rejection(s.auth.signIn('a@example.com', 'nope'));
    expect(error.code).toBe('invalidCredentials');
    expect(error.message).toBe('Incorrect e-mail or password.');
  });

  it('signs up (transitional): checks the name, stores the consent, creates profile and Starter Deck', async () => {
    const starterCards = STARTER_DECK.map((c) => c.cardId);
    let profileCreated = false;
    const { fake, s } = setup(
      {
        'select:profiles': (call) => (filter(call, 'ilike', 'username') !== undefined ? { data: [] } : { data: profileCreated ? [{ id: 'user-new', username: 'Sir_Merlin' }] : [] }),
        'rpc:create_profile': () => {
          profileCreated = true;
          return { data: [{ id: 'user-new', username: 'Sir_Merlin', rank: 1000, wins: 0, losses: 0, total_games: 0, hero_id: 1 }] };
        },
        'select:decks': { data: [] },
        'select:cards': { data: starterCards.map((id) => ({ id, rarity: 'common' })) },
        'select:player_cards': { data: starterCards.map((id) => ({ card_id: id, quantity: 2 })) },
        'insert:decks': { data: { id: 'starter' } },
        'insert:deck_cards': { data: null },
        'update:decks': { data: null },
        'select:player_currency': { data: { gold_amount: 500 } },
      },
      { user: null },
    );
    const result = await s.auth.signUp({ email: ' new@example.com ', password: 'secret1', username: 'Sir_Merlin', consent: { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } });
    expect(result).toMatchObject({ username: 'Sir_Merlin', usernameAdjusted: false });
    expect(result.session?.userId).toBe('user-new');
    expect(filter(fake.callsTo('select:profiles')[0], 'ilike', 'username')).toBe('Sir\\_Merlin');
    const signUp = fake.callsTo('auth:signUp')[0].args as { email: string; options: { data: Record<string, unknown> } };
    expect(signUp.email).toBe('new@example.com');
    expect(signUp.options.data).toMatchObject({
      username: 'Sir_Merlin',
      legal: { terms_version: '1.0', privacy_version: '1.0', age_confirmed: true, source: 'registration' },
      privacy_version_seen: '1.0',
    });
    expect(fake.callsTo('rpc:create_profile')[0].args).toEqual({ user_id: 'user-new', user_username: 'Sir_Merlin', initial_rank: 1000 });
    expect(fake.callsTo('insert:decks')[0].values).toMatchObject({ user_id: 'user-new', name: 'Starter Deck' });
    expect(fake.callsTo('insert:deck_cards')[0].values).toHaveLength(15);
  });

  it('signs up (2.0): the server completes the account and may adjust the name', async () => {
    const { s, fake } = setup(
      {
        'rpc:check_username': { data: { username: 'Merlin', available: true, problem: null } },
        'rpc:ensure_my_profile': { data: { profile: { id: 'user-new', username: 'Merlin_2' }, gold: 500, legal: null, created: true, usernameAdjusted: true } },
      },
      { user: null },
    );
    const result = await s.auth.signUp({ email: 'n@example.com', password: 'secret1', username: 'Merlin', consent: { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } });
    expect(result).toMatchObject({ username: 'Merlin_2', usernameAdjusted: true });
    expect(fake.trace).toEqual(['rpc:check_username', 'auth:signUp', 'rpc:ensure_my_profile']);
  });

  it('refuses a taken or invalid username before creating the login', async () => {
    const { s, fake } = setup({ 'rpc:check_username': { data: { username: 'merlin', available: false, problem: 'taken' } } }, { user: null });
    const consent = { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } as const;
    expect((await rejection(s.auth.signUp({ email: 'n@example.com', password: 'secret1', username: 'merlin', consent }))).code).toBe('usernameTaken');
    const invalid = await rejection(s.auth.signUp({ email: 'n@example.com', password: 'secret1', username: 'admin', consent }));
    expect(invalid).toMatchObject({ code: 'validation', details: { field: 'username', problem: 'reserved' } });
    expect((await rejection(s.auth.signUp({ email: 'bad', password: 'secret1', username: 'Merlin', consent }))).code).toBe('invalidEmail');
    expect((await rejection(s.auth.signUp({ email: 'n@example.com', password: '123', username: 'Merlin', consent }))).code).toBe('weakPassword');
    expect(fake.callsTo('auth:signUp')).toHaveLength(0);
  });

  it('reports an existing e-mail when confirmation is on (user without identities)', async () => {
    const { s } = setup(
      { 'rpc:check_username': { data: { username: 'Merlin', available: true, problem: null } } },
      { user: null, replies: { signUp: { data: { user: { id: 'x', identities: [] }, session: null } } } },
    );
    const error = await rejection(s.auth.signUp({ email: 'n@example.com', password: 'secret1', username: 'Merlin', consent: { termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true } }));
    expect(error.code).toBe('emailTaken');
  });

  it('accepts the Terms (2.0): server record first, then the metadata copy and a fresh token', async () => {
    const { s, fake } = setup({ 'rpc:accept_terms': { data: { accepted: true, termsVersion: '1.0', currentTermsVersion: '1.0', needsAcceptance: false } } });
    const result = await s.auth.acceptLegal({ termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true });
    expect(result?.legal).toMatchObject({ accepted: true, termsVersion: '1.0', needsAcceptance: false });
    expect(fake.trace).toEqual(['rpc:accept_terms', 'auth:updateUser', 'auth:refresh']);
    expect(fake.callsTo('rpc:accept_terms')[0].args).toEqual({ p_terms_version: '1.0', p_privacy_version: '1.0', p_age_confirmed: true });
    expect(fake.callsTo('auth:updateUser')[0].args).toMatchObject({ data: { legal: { terms_version: '1.0', source: 'login_prompt' }, privacy_version_seen: '1.0' } });
    expect(result?.acceptedTermsVersion).toBe('1.0');
  });

  it('accepts the Terms (transitional): the metadata record is required', async () => {
    const { s, fake } = setup({}, { replies: { updateUser: { error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } } } });
    expect((await rejection(s.auth.acceptLegal({ termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true }))).code).toBe('network');
    expect(fake.trace).toEqual(['rpc:accept_terms', 'auth:updateUser']);
    // With the server record the failed copy is only logged.
    const modern = setup({ 'rpc:accept_terms': { data: {} } }, { replies: { updateUser: { error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } } } });
    await expect(modern.s.auth.acceptLegal({ termsVersion: '1.0', privacyVersion: '1.0', ageConfirmed: true })).resolves.toBeTruthy();
  });

  it('maps legal_version_mismatch to "read the new version and accept again"', async () => {
    const { s } = setup({ 'rpc:accept_terms': raise('legal_version_mismatch') });
    const error = await rejection(s.auth.acceptLegal({ termsVersion: '0.9', privacyVersion: '1.0', ageConfirmed: true }));
    expect(error.code).toBe('conflict');
    expect(error.details.reason).toBe('legal_version_mismatch');
    expect(error.message).toMatch(/accept it again/i);
  });

  it('signs out on this device, also when the logout request fails', async () => {
    const ok = setup();
    await ok.s.auth.signOut();
    expect(ok.fake.callsTo('auth:signOut')[0].args).toEqual({ scope: 'local' });
    const offline = setup({}, { replies: { signOut: { error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } } } });
    await offline.s.auth.signOut();
    expect(offline.fake.trace).toEqual(['auth:signOut', 'auth:removeSession']);
    expect(await offline.s.auth.getSession()).toBeNull();
  });

  it('reports session changes with 2.0 event names and unsubscribes', async () => {
    const { s, fake } = setup();
    const events: string[] = [];
    const stop = s.auth.onSessionChange((session, event) => events.push(`${event}:${session?.userId ?? '-'}`));
    await Promise.resolve();
    fake.emit('TOKEN_REFRESHED');
    stop();
    fake.emit('SIGNED_OUT');
    expect(events).toEqual([`initial:${UID}`, `tokenRefreshed:${UID}`]);
  });

  it('markPrivacySeen stores only the seen version', async () => {
    const { s, fake } = setup();
    await s.auth.markPrivacySeen('1.1');
    expect(fake.callsTo('auth:updateUser')[0].args).toEqual({ data: { privacy_version_seen: '1.1' } });
  });
});

describe('profile', () => {
  it('getMyAccount (2.0) maps ensure_my_profile', async () => {
    const legal = { accepted: true, termsVersion: '1.0', privacyVersion: '1.0', acceptedAt: 'x', currentTermsVersion: '1.0', currentPrivacyVersion: '1.0', needsAcceptance: false };
    const { s } = setup({
      'rpc:ensure_my_profile': { data: { profile: { id: UID, username: 'Merlin', rank: 1025, totalGames: 3, wins: 2, losses: 0, draws: 1, heroId: 4, cardBackId: 7, createdAt: 'c' }, gold: 900, legal, created: false, usernameAdjusted: false } },
    });
    expect(await s.profile.getMyAccount()).toEqual({
      profile: { id: UID, username: 'Merlin', rank: 1025, totalGames: 3, wins: 2, losses: 0, draws: 1, heroId: 4, cardBackId: 7, createdAt: 'c' },
      gold: 900,
      legal,
      created: false,
      usernameAdjusted: false,
    });
  });

  it('getMyAccount (transitional) reads profile and gold; legal comes from the session then', async () => {
    const { s, fake } = setup({
      'select:profiles': { data: [{ id: UID, username: 'Merlin', rank: 1000, wins: 1, losses: 1, total_games: 2, hero_id: 1 }] },
      'select:player_currency': { data: [{ gold_amount: 120 }] },
    });
    const account = await s.profile.getMyAccount();
    expect(account).toMatchObject({ gold: 120, legal: null, created: false, profile: { username: 'Merlin', draws: 0, cardBackId: 1 } });
    expect(filter(fake.callsTo('select:profiles')[0], 'eq', 'id')).toBe(UID);
  });

  it('match history: 2.0 columns, draws, durations, paging', async () => {
    const { s, fake } = setup({
      'select:game_history': {
        data: [
          { id: 'g1', created_at: 't1', player_id: UID, opponent_id: 'o', winner_id: UID, game_duration: '00:05:23', opponent: { username: 'Nyx' }, end_reason: 'heroDefeated', turns: 12 },
          { id: 'g2', created_at: 't2', player_id: 'o', opponent_id: UID, winner_id: null, game_duration: '1 day 00:00:01', player: { username: 'Borin' }, end_reason: 'heroDefeated', turns: 30 },
          { id: 'g3', created_at: 't3', player_id: 'o', opponent_id: UID, winner_id: 'o', game_duration: null, player: null, end_reason: 'surrender', turns: 2 },
        ],
        count: 23,
      },
    });
    const page = await s.profile.getMatchHistory(1, 10);
    expect(page.total).toBe(23);
    expect(page.hasMore).toBe(true);
    expect(page.items.map((m) => [m.result, m.won, m.opponentName, m.durationSeconds, m.endReason])).toEqual([
      ['win', true, 'Nyx', 323, 'heroDefeated'],
      ['draw', false, 'Borin', 86401, 'heroDefeated'],
      ['loss', false, null, null, 'surrender'],
    ]);
    expect(fake.callsTo('select:game_history')[0].range).toEqual([10, 19]);
    expect(fake.callsTo('select:game_history')[0].columns).toContain('end_reason');
  });

  it('match history falls back to the 1.x columns while a60 is missing', async () => {
    const { s, fake } = setup({
      'select:game_history': (call) =>
        call.columns?.includes('end_reason')
          ? { error: { code: '42703', message: 'column game_history.end_reason does not exist' } }
          : { data: [{ id: 'g', created_at: 't', player_id: UID, winner_id: UID, game_duration: 'PT1M', opponent: { username: 'X' } }], count: 1 },
    });
    const page = await s.profile.getMatchHistory(0, 10);
    expect(page.items[0]).toMatchObject({ result: 'win', endReason: null, turns: null, durationSeconds: 60 });
    expect(page.hasMore).toBe(false);
    await s.profile.getMatchHistory(0, 10);
    expect(fake.callsTo('select:game_history').filter((c) => c.columns?.includes('end_reason'))).toHaveLength(1);
  });

  it('setHero: 2.0 RPC, else own-row update', async () => {
    const modern = setup({ 'rpc:set_hero': { data: { heroId: 3 } } });
    await modern.s.profile.setHero(3);
    expect(modern.fake.callsTo('rpc:set_hero')[0].args).toEqual({ p_hero_id: 3 });
    const old = setup({ 'update:profiles': { data: [{ id: UID }] } });
    await old.s.profile.setHero(3);
    const update = old.fake.callsTo('update:profiles')[0];
    expect(update.values).toEqual({ hero_id: 3 });
    expect(filter(update, 'eq', 'id')).toBe(UID);
    const missing = setup({ 'update:profiles': { data: [] } });
    expect((await rejection(missing.s.profile.setHero(3))).code).toBe('notFound');
    const unknown = setup({ 'rpc:set_hero': raise('unknown_hero') });
    expect((await rejection(unknown.s.profile.setHero(99))).message).toBe('This hero is not available.');
  });

  it('setUsername: rules locally, 2.0 RPC, not available before it', async () => {
    const { s, fake } = setup();
    expect((await rejection(s.profile.setUsername('x'))).details).toMatchObject({ problem: 'too_short' });
    expect((await rejection(s.profile.setUsername('Valid_Name'))).code).toBe('unavailable');
    expect(fake.trace).toEqual(['rpc:set_username']);
    const modern = setup({ 'rpc:set_username': { data: { username: 'Valid_Name' } } });
    expect(await modern.s.profile.setUsername(' Valid_Name ')).toBe('Valid_Name');
    const taken = setup({ 'rpc:set_username': raise('taken') });
    expect((await rejection(taken.s.profile.setUsername('Valid_Name'))).code).toBe('usernameTaken');
    const soon = setup({ 'rpc:set_username': raise('rename_too_soon') });
    expect((await rejection(soon.s.profile.setUsername('Valid_Name'))).message).toMatch(/30 days/);
  });
});

describe('catalog and collection', () => {
  it('reads catalogue tables and maps cards', async () => {
    const { s, fake } = setup({
      'select:cards': { data: [card(1, 'Legendary', { type: 'spell', attack: null, health: null })] },
      'select:heroes': { data: [{ id: 1, name: 'Ignis', image: 'ignis', ability_name: 'Fireblast', ability_description: 'd', ability_cost: 2 }] },
      'select:card_packs': { data: [{ id: 2, name: 'Premium', description: 'd', price: 300, image: 'p' }] },
      'select:challenges': { data: [{ id: 1, name: 'n', description: 'd', reward_gold: 50, condition_type: 'win', condition_value: 3, reset_period: 'daily' }] },
    });
    expect(await s.catalog.getCards()).toEqual([{ id: 1, name: 'Card 1', type: 'spell', rarity: 'legendary', manaCost: 1, attack: null, health: null, effect: '', image: 'card1' }]);
    expect(fake.callsTo('select:cards')[0].order).toEqual([
      ['mana_cost', true],
      ['name', true],
    ]);
    expect((await s.catalog.getHeroes())[0]).toEqual({ id: 1, name: 'Ignis', image: 'ignis', health: 30, abilityName: 'Fireblast', abilityDescription: 'd', abilityCost: 2 });
    expect((await s.catalog.getPacks())[0]).toMatchObject({ id: 2, price: 300 });
    expect((await s.catalog.getChallenges())[0]).toMatchObject({ rewardGold: 50, resetPeriod: 'daily' });
  });

  it('reads the own collection and gold', async () => {
    const { s, fake } = setup({
      'select:player_cards': { data: [{ quantity: 2, card: card(9) }, { quantity: 0, card: card(3) }, { quantity: 1, card: null }, { quantity: 1, card: card(2) }] },
      'select:player_currency': { data: [{ gold_amount: 450 }] },
    });
    expect((await s.collection.getMyCards()).map((c) => [c.card.id, c.quantity])).toEqual([
      [2, 1],
      [9, 2],
    ]);
    expect(filter(fake.callsTo('select:player_cards')[0], 'eq', 'player_id')).toBe(UID);
    expect(await s.collection.getMyGold()).toBe(450);
  });

  it('rejects with unauthenticated when nobody is signed in', async () => {
    const { s, fake } = setup({}, { user: null });
    expect((await rejection(s.collection.getMyGold())).code).toBe('unauthenticated');
    expect(fake.calls).toHaveLength(0);
  });
});

describe('decks', () => {
  const deckRow = (id: string, cards: DeckCard[], isActive: boolean, updated = '2026-12-01') => ({
    id,
    name: id,
    is_active: isActive,
    created_at: '2026-01-01',
    updated_at: updated,
    deck_cards: cards.map((c) => ({ card_id: c.cardId, quantity: c.quantity })),
  });

  it('lists the active deck first, then the newest', async () => {
    const { s } = setup({ 'select:decks': { data: [deckRow('old', [], false, '2026-01-02'), deckRow('new', [], false, '2026-12-02'), deckRow('active', [], true, '2025-01-01')] } });
    expect((await s.decks.getMyDecks()).map((d) => d.id)).toEqual(['active', 'new', 'old']);
  });

  it('refuses obviously broken decks without a request', async () => {
    const { s, fake } = setup();
    const error = await rejection(s.decks.saveDeck({ id: null, name: '  ', cards: deck30().slice(1) }));
    expect(error.code).toBe('validation');
    expect((error.details.issues as { code: string }[]).map((i) => i.code)).toEqual(['deck_name_invalid', 'deck_size']);
    expect(fake.calls).toHaveLength(0);
  });

  it('saves through save_deck (2.0) with merged cards', async () => {
    const { s, fake } = setup({ 'rpc:save_deck': { data: { deckId: 'd1', isActive: true } } });
    const cards = [...deck30().slice(0, 14), { cardId: 15, quantity: 1 }, { cardId: 15, quantity: 1 }];
    expect(await s.decks.saveDeck({ id: null, name: ' Fire ', cards, makeActive: true })).toEqual({ deckId: 'd1', isActive: true });
    const args = fake.callsTo('rpc:save_deck')[0].args as { p_cards: DeckCard[] };
    expect(args).toMatchObject({ p_deck_id: null, p_name: 'Fire', p_make_active: true });
    expect(args.p_cards).toEqual(deck30());
  });

  it('maps server deck codes to deck issues', async () => {
    const { s } = setup({ 'rpc:save_deck': raise('card_not_owned') });
    const error = await rejection(s.decks.saveDeck({ id: 'd1', name: 'Fire', cards: deck30() }));
    expect(error).toMatchObject({ code: 'validation', details: { issues: [{ code: 'card_not_owned' }] } });
  });

  it('transitional edit of the active deck: new deck, switch, then delete the old one', async () => {
    const old = deck30();
    const next = deck30(20);
    const { s, fake } = setup({
      'select:decks': { data: [deckRow('d-old', old, true)] },
      'select:cards': { data: rarityRows(next) },
      'select:player_cards': { data: ownedRows(next) },
      'insert:decks': { data: [{ id: 'd-new' }] },
      'insert:deck_cards': { data: null },
      'update:decks': { data: null },
      'delete:decks': { data: null },
    });
    expect(await s.decks.saveDeck({ id: 'd-old', name: 'Renamed', cards: next })).toEqual({ deckId: 'd-new', isActive: true });
    expect(fake.trace.filter((r) => !r.startsWith('select:'))).toEqual(['rpc:save_deck', 'insert:decks', 'insert:deck_cards', 'update:decks', 'delete:decks']);
    expect(fake.callsTo('insert:decks')[0].values).toEqual({ user_id: UID, name: 'Renamed', is_active: false });
    expect(filter(fake.callsTo('update:decks')[0], 'eq', 'id')).toBe('d-new');
    expect(filter(fake.callsTo('delete:decks')[0], 'eq', 'id')).toBe('d-old');
  });

  it('transitional save never touches the old deck when writing the new one fails', async () => {
    const cards = deck30();
    const { s, fake } = setup({
      'select:decks': { data: [deckRow('d-old', cards, true)] },
      'select:cards': { data: rarityRows(cards) },
      'select:player_cards': { data: ownedRows(cards) },
      'insert:decks': { data: [{ id: 'd-new' }] },
      'insert:deck_cards': raise('Deck cannot contain more than 30 cards'),
      'delete:decks': { data: null },
    });
    const error = await rejection(s.decks.saveDeck({ id: 'd-old', name: 'X', cards }));
    expect(error.details.issues).toEqual([expect.objectContaining({ code: 'deck_size' })]);
    expect(fake.callsTo('delete:decks').map((c) => filter(c, 'eq', 'id'))).toEqual(['d-new']);
    expect(fake.callsTo('update:decks')).toHaveLength(0);
  });

  it('transitional save validates ownership, legendaries and the deck limit first', async () => {
    const cards = deck30();
    const { s, fake } = setup({
      'select:decks': { data: Array.from({ length: 20 }, (_, i) => deckRow(`d${i}`, [], i === 0)) },
      'select:cards': { data: cards.map((c) => ({ id: c.cardId, rarity: c.cardId === 1 ? 'legendary' : 'common' })) },
      'select:player_cards': { data: ownedRows(cards).map((r) => (r.card_id === 2 ? { ...r, quantity: 1 } : r)) },
    });
    const error = await rejection(s.decks.saveDeck({ id: null, name: 'X', cards }));
    expect((error.details.issues as { code: string; cardId?: number }[]).map((i) => [i.code, i.cardId])).toEqual([
      ['legendary_limit', 1],
      ['card_not_owned', 2],
      ['deck_limit', undefined],
    ]);
    expect(fake.trace.some((r) => !r.startsWith('select:') && r !== 'rpc:save_deck')).toBe(false);
  });

  it('transitional delete of the active deck activates a playable deck before deleting', async () => {
    const playable = deck30();
    const { s, fake } = setup({
      'select:decks': { data: [deckRow('active', playable, true), deckRow('broken', playable.slice(2), false, '2026-12-05'), deckRow('ok', playable, false)] },
      'select:cards': { data: rarityRows(playable) },
      'select:player_cards': { data: ownedRows(playable) },
      'update:decks': { data: null },
      'delete:decks': { data: null },
    });
    expect(await s.decks.deleteDeck('active')).toEqual({ deletedId: 'active', activeDeckId: 'ok' });
    expect(fake.trace.filter((r) => r === 'update:decks' || r === 'delete:decks')).toEqual(['update:decks', 'delete:decks']);
    expect(filter(fake.callsTo('update:decks')[0], 'eq', 'id')).toBe('ok');
  });

  it('delete_deck (2.0) returns the new active deck', async () => {
    const { s } = setup({ 'rpc:delete_deck': { data: { deletedId: 'a', activeDeckId: 'starter' } } });
    expect(await s.decks.deleteDeck('a')).toEqual({ deletedId: 'a', activeDeckId: 'starter' });
    const gone = setup({ 'rpc:delete_deck': raise('deck_not_found') });
    expect((await rejection(gone.s.decks.deleteDeck('a'))).code).toBe('notFound');
  });

  it('transitional activation is one UPDATE and only for playable decks', async () => {
    const cards = deck30();
    const { s, fake } = setup({
      'select:decks': { data: [deckRow('a', cards, false), deckRow('short', cards.slice(1), false)] },
      'select:cards': { data: rarityRows(cards) },
      'select:player_cards': { data: ownedRows(cards) },
      'update:decks': { data: null },
    });
    await s.decks.setActiveDeck('a');
    const update = fake.callsTo('update:decks');
    expect(update).toHaveLength(1);
    expect(update[0].values).toEqual({ is_active: true });
    expect([filter(update[0], 'eq', 'id'), filter(update[0], 'eq', 'user_id')]).toEqual(['a', UID]);
    expect((await rejection(s.decks.setActiveDeck('short'))).details.issues).toEqual([expect.objectContaining({ code: 'deck_size' })]);
    expect((await rejection(s.decks.setActiveDeck('nope'))).code).toBe('notFound');
    expect(fake.callsTo('update:decks')).toHaveLength(1);
  });
});

describe('store', () => {
  it('buy_pack (2.0) maps cards, balance and a dropped card back', async () => {
    const { s } = setup({
      'rpc:buy_pack': { data: { packId: 1, cards: [{ ...card(5), isNew: true, owned: 1 }], goldBalance: 400, cardBack: { id: 7, slug: 'amethyst-eclipse', name: 'Amethyst Eclipse', rarity: 'epic' } } },
    });
    const purchase = await s.store.buyPack(1);
    expect(purchase).toMatchObject({ packId: 1, goldBalance: 400, cardBack: { id: 7, rarity: 'epic' } });
    expect(purchase.cards[0]).toMatchObject({ id: 5, isNew: true, owned: 1, manaCost: 5 });
  });

  it('transitional purchase passes only the own id and computes new cards', async () => {
    const { s, fake } = setup({
      'rpc:purchase_card_pack': { data: JSON.stringify([card(5), card(5), card(6)]) },
      'select:player_cards': { data: [{ card_id: 5, quantity: 2 }, { card_id: 6, quantity: 3 }] },
      'select:player_currency': { data: [{ gold_amount: 50 }] },
    });
    const purchase = await s.store.buyPack(2);
    expect(fake.callsTo('rpc:purchase_card_pack')[0].args).toEqual({ p_pack_id: 2, p_user_id: UID });
    expect(purchase.cards.map((c) => [c.id, c.isNew, c.owned])).toEqual([
      [5, true, 1],
      [5, false, 2],
      [6, false, 3],
    ]);
    expect(purchase).toMatchObject({ goldBalance: 50, cardBack: null });
  });

  it('reports how much gold is missing', async () => {
    const { s } = setup({
      'rpc:purchase_card_pack': raise('Nedostatek zlata pro nákup balíčku'),
      'select:card_packs': { data: [{ price: 300 }] },
      'select:player_currency': { data: [{ gold_amount: 120 }] },
    });
    const error = await rejection(s.store.buyPack(2));
    expect(error).toMatchObject({ code: 'insufficientGold', details: { missing: 180 } });
    expect(error.message).toBe('Not enough gold. You need 180 more.');
    const modern = setup({ 'rpc:buy_pack': raise('not_enough_gold'), 'select:card_packs': { error: { code: 'x', message: 'down' } } });
    expect((await rejection(modern.s.store.buyPack(2))).message).toBe('Not enough gold.');
  });
});

describe('challenges', () => {
  const row = (id: number, period: string | null, extra: Record<string, unknown> = {}) => ({
    challenge_id: id,
    challenge_name: `C${id}`,
    challenge_description: 'd',
    challenge_reward: 50,
    challenge_condition_type: 'win',
    challenge_condition_value: 3,
    challenge_reset_period: period,
    progress: 1,
    completed: false,
    reward_claimed: false,
    last_reset: '2026-12-18T10:00:00.000Z',
    ...extra,
  });

  it('transitional list passes the own id and computes the reset time', async () => {
    const { s, fake } = setup({ 'rpc:get_player_challenges': { data: [row(1, 'daily'), row(2, null)] } });
    const list = await s.challenges.getMyChallenges();
    expect(fake.callsTo('rpc:get_player_challenges')[0].args).toEqual({ p_player_id: UID });
    expect(list.map((c) => c.resetsAt)).toEqual(['2026-12-19T10:00:00.000Z', null]);
  });

  it('the board orders unlimited → daily → weekly and splits accepted / available', async () => {
    const { s } = setup({
      'rpc:get_my_challenges': { data: [row(3, 'weekly', { resets_at: 'w' }), row(1, 'daily')] },
      'select:challenges': {
        data: [1, 2, 3, 4, 5].map((id) => ({ id, name: `C${id}`, reset_period: id === 4 ? null : id === 5 ? 'weekly' : id === 2 ? 'daily' : 'weekly' })),
      },
    });
    const board = await s.challenges.getBoard();
    expect(board.active.map((c) => [c.challenge.id, c.resetsAt])).toEqual([
      [1, '2026-12-19T10:00:00.000Z'],
      [3, 'w'],
    ]);
    expect(board.available.map((c) => c.id)).toEqual([4, 2, 5]);
  });

  it('accept: 2.0 RPC, transitional insert, duplicates are "already accepted"', async () => {
    const modern = setup({ 'rpc:accept_challenge': { data: {} } });
    await modern.s.challenges.accept(2);
    expect(modern.fake.callsTo('rpc:accept_challenge')[0].args).toEqual({ p_challenge_id: 2 });
    const old = setup({ 'insert:player_challenges': { error: { code: '23505', message: 'duplicate key value violates unique constraint' } } });
    const error = await rejection(old.s.challenges.accept(2));
    expect(error.code).toBe('alreadyDone');
    expect(old.fake.callsTo('insert:player_challenges')[0].values).toMatchObject({ player_id: UID, challenge_id: 2 });
  });

  it('transitional claim locks the row before paying, once', async () => {
    const { s, fake } = setup({
      'update:player_challenges': (call) => (call.values && (call.values as Row).reward_claimed ? { data: [{ challenge_id: 4, challenge: { reward_gold: 75, reset_period: null } }] } : { data: [] }),
      'rpc:award_challenge_completion': { data: null },
      'delete:player_challenges': { data: null },
      'select:player_currency': { data: [{ gold_amount: 575 }] },
    });
    expect(await s.challenges.claim(4)).toEqual({ challengeId: 4, gold: 75, goldBalance: 575, unlockedCardBacks: [] });
    const lock = fake.callsTo('update:player_challenges')[0];
    expect(lock.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'player_id', UID],
        ['eq', 'completed', true],
        ['eq', 'reward_claimed', false],
      ]),
    );
    expect(fake.trace.filter((r) => !r.startsWith('select:'))).toEqual(['rpc:claim_challenge', 'update:player_challenges', 'rpc:award_challenge_completion', 'delete:player_challenges']);
  });

  it('transitional claim refuses unfinished or paid challenges and releases the lock on failure', async () => {
    const none = setup({ 'update:player_challenges': { data: [] } });
    expect((await rejection(none.s.challenges.claim(4))).code).toBe('validation');
    expect(none.fake.callsTo('rpc:award_challenge_completion')).toHaveLength(0);
    const failing = setup({
      'update:player_challenges': { data: [{ challenge_id: 4, challenge: { reward_gold: 75, reset_period: 'daily' } }] },
      'rpc:award_challenge_completion': { error: { code: '57014', message: 'canceling statement due to statement timeout' } },
    });
    expect((await rejection(failing.s.challenges.claim(4))).code).toBe('server');
    expect(failing.fake.callsTo('update:player_challenges').map((c) => c.values)).toEqual([{ reward_claimed: true }, { reward_claimed: false }]);
  });

  it('claim_challenge (2.0) maps unlocked card backs', async () => {
    const { s } = setup({ 'rpc:claim_challenge': { data: { challengeId: 4, gold: 75, goldBalance: 900, unlockedCardBacks: [{ id: 5, slug: 'ley-line-conduit', name: 'Ley-Line Conduit', rarity: 'rare' }] } } });
    expect(await s.challenges.claim(4)).toEqual({ challengeId: 4, gold: 75, goldBalance: 900, unlockedCardBacks: [{ id: 5, slug: 'ley-line-conduit', name: 'Ley-Line Conduit', rarity: 'rare' }] });
    const twice = setup({ 'rpc:claim_challenge': raise('not_claimable') });
    expect((await rejection(twice.s.challenges.claim(4))).code).toBe('validation');
  });
});

type Row = Record<string, unknown>;

describe('leaderboard', () => {
  const profile = (id: string, wins: number, losses: number, draws = 0, rank = 1000) => ({ id, username: id, rank, wins, losses, draws, total_games: wins + losses + draws });
  const viewRow = (id: string, extra: Record<string, unknown>) => ({ id, username: id, rank: 1000, wins: 1, losses: 1, draws: 0, total_games: 2, hero_id: 1, card_back_id: 1, win_rate: null, rank_position: 1, wins_position: 1, win_rate_position: null, ...extra });

  it('2.0 view: server order and positions, my row marked, count on the view', async () => {
    const { s, fake } = setup({
      'select:leaderboard': (call) =>
        call.options?.head
          ? { count: 160 }
          : { data: [viewRow('a', { rank: 1300, wins: 9, rank_position: 1, win_rate: 0.9 }), viewRow(UID, { rank_position: 2, win_rate: null })] },
    });
    const page = await s.leaderboard.getLeaderboard({ sort: 'rank' });
    expect(page).toMatchObject({ totalPlayers: 160, minGamesForWinRate: 10 });
    expect(page.entries.map((e) => [e.position, e.username, e.isMe, e.winRate])).toEqual([
      [1, 'a', false, 0.9],
      [2, UID, true, null],
    ]);
    const list = fake.callsTo('select:leaderboard').find((c) => c.limit === 100);
    expect(list?.order).toEqual([['rank_position', true]]);
    expect(fake.callsTo('select:profiles')).toHaveLength(0);
  });

  it('2.0 view: win rate skips players below the minimum; ascending reverses by position', async () => {
    const { s, fake } = setup({ 'select:leaderboard': (call) => (call.options?.head ? { count: 3 } : { data: [viewRow('x', { win_rate: 0.5, win_rate_position: 7 })] }) });
    const page = await s.leaderboard.getLeaderboard({ sort: 'winRate', direction: 'asc' });
    // Ascending is not a ranking: no place, so no medal (menus-b review H2).
    expect(page.entries[0]).toMatchObject({ position: null, winRate: 0.5 });
    expect((await s.leaderboard.getLeaderboard({ sort: 'winRate' })).entries[0]).toMatchObject({ position: 7 });
    expect((await s.leaderboard.getLeaderboard({ sort: 'losses' })).entries[0].position).toBeNull();
    expect((await s.leaderboard.getLeaderboard({ sort: 'username' })).entries[0].position).toBeNull();
    const list = fake.callsTo('select:leaderboard').find((c) => c.limit === 100);
    expect(list?.filters).toEqual([['not.is', 'win_rate', null]]);
    expect(list?.order).toEqual([['win_rate_position', false]]);
    await s.leaderboard.getLeaderboard({ sort: 'losses' });
    expect(fake.callsTo('select:leaderboard').filter((c) => c.limit === 100).at(-1)?.order).toEqual([
      ['losses', false],
      ['rank_position', true],
    ]);
  });

  it('before a70: orders profiles in the database and marks me', async () => {
    const { s, fake } = setup({
      'select:leaderboard': missingTable('leaderboard'),
      'select:profiles': (call) => (call.options?.head ? { data: null, count: 160 } : { data: [profile('a', 9, 1, 0, 1300), profile(UID, 1, 1)] }),
    });
    const page = await s.leaderboard.getLeaderboard({ sort: 'rank' });
    expect(page.totalPlayers).toBe(160);
    expect(page.entries.map((e) => [e.position, e.username, e.isMe, e.winRate])).toEqual([
      [1, 'a', false, 0.9],
      [2, UID, true, null],
    ]);
    const list = fake.callsTo('select:profiles').find((c) => c.limit === 100);
    expect(list?.order[0]).toEqual(['rank', false]);
    expect(fake.trace[0]).toBe('select:leaderboard');
  });

  it('before a70: win rate over every player with enough games, with the view tie-breaks', async () => {
    const { s, fake } = setup({
      'select:leaderboard': missingTable('leaderboard'),
      'select:profiles': (call) => {
        if (call.options?.head) return { count: 5 };
        if (call.limit === 1) return { data: [{ draws: 0 }] };
        return { data: [profile('lucky', 10, 0), profile('steady', 20, 0), profile('half', 5, 5), profile('drawer', 5, 3, 2)] };
      },
    });
    const page = await s.leaderboard.getLeaderboard({ sort: 'winRate' });
    // equal rate, games and points: by id
    expect(page.entries.map((e) => [e.username, e.position])).toEqual([
      ['steady', 1],
      ['lucky', 2],
      ['drawer', 3],
      ['half', 4],
    ]);
    const read = fake.callsTo('select:profiles').find((c) => c.range);
    expect(filter(read as FakeCall, 'gte', 'total_games')).toBe(10);
    expect(read?.range).toEqual([0, 999]);
    const asc = await s.leaderboard.getLeaderboard({ sort: 'winRate', direction: 'asc' });
    expect([asc.entries[0].username, asc.entries[0].position]).toEqual(['half', null]);
  });

  it('works without the draws column (before a10)', async () => {
    const { s, fake } = setup({
      'select:leaderboard': missingTable('leaderboard'),
      'select:profiles': (call) => {
        if (call.options?.head) return { count: 1 };
        if (call.columns === 'draws') return { error: { code: '42703', message: 'column profiles.draws does not exist' } };
        return { data: [{ id: 'a', username: 'a', rank: 1000, wins: 1, losses: 0, total_games: 1 }] };
      },
    });
    const page = await s.leaderboard.getLeaderboard({ sort: 'wins' });
    expect(page.entries[0]).toMatchObject({ draws: 0, totalGames: 1 });
    expect(fake.calls.find((c) => c.limit === 100)?.columns).not.toContain('draws');
  });
});

describe('cosmetics', () => {
  it('only the default back before a30; buying is not available', async () => {
    const { s } = setup();
    expect(await s.cosmetics.getMyCardBacks()).toEqual({ equippedId: 1, backs: [expect.objectContaining({ id: 1, slug: 'sanctum-seal', owned: true })], available: false, canBuy: false, canEquip: false });
    await s.cosmetics.equipCardBack(1);
    expect((await rejection(s.cosmetics.equipCardBack(2))).code).toBe('unavailable');
    expect((await rejection(s.cosmetics.buyCardBack(2))).code).toBe('unavailable');
  });

  it('treats RPCs not granted to clients yet like missing ones', async () => {
    const { s, caps } = setup({ 'rpc:get_my_card_backs': { error: { code: '42501', message: 'permission denied for function get_my_card_backs' } } });
    expect((await s.cosmetics.getMyCardBacks()).backs).toHaveLength(1);
    expect(caps.state('rpc.get_my_card_backs')).toBe('absent');
  });

  it('maps the 2.0 card back RPCs', async () => {
    const { s } = setup({
      'rpc:get_my_card_backs': {
        data: {
          equippedId: 6,
          backs: [
            { id: 1, slug: 'sanctum-seal', name: 'Sanctum Seal', rarity: 'common', unlockType: 'default', priceGold: null, description: 'Every player has it.', owned: true, unlockedAt: null, source: 'default', progress: null },
            { id: 6, slug: 'astral-astrolabe', name: 'Astral Astrolabe', rarity: 'rare', unlockType: 'challenge', priceGold: null, description: 'd', owned: false, unlockedAt: null, source: null, progress: { current: 2, target: 4 } },
          ],
        },
      },
      'rpc:buy_card_back': { data: { cardBack: { id: 2, slug: 'moonstone-ward', name: 'Moonstone Ward', rarity: 'common' }, goldBalance: 100 } },
      'rpc:equip_card_back': raise('not_owned'),
    });
    const backs = await s.cosmetics.getMyCardBacks();
    expect(backs.equippedId).toBe(6);
    expect(backs.backs[1]).toMatchObject({ unlockType: 'challenge', progress: { current: 2, target: 4 } });
    expect(await s.cosmetics.buyCardBack(2)).toEqual({ cardBack: { id: 2, slug: 'moonstone-ward', name: 'Moonstone Ward', rarity: 'common' }, goldBalance: 100 });
    expect((await rejection(s.cosmetics.equipCardBack(6))).message).toBe("You haven't unlocked this card back yet.");
  });
});

describe('transitional path register', () => {
  const sources = import.meta.glob<string>(['./*.ts', '!./*.test.ts', '!./fakeSupabase.ts', '!./transitional.ts'], { query: '?raw', import: 'default', eager: true });
  const code = Object.values(sources).join('\n');

  it('lists exactly the capabilities the code checks', () => {
    const used = new Set([...code.matchAll(/\b(?:prefer|has)\(\s*'([a-z]+\.[a-z_.]+)'/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(10);
    expect(new Set(TRANSITIONAL_PATHS.map((p) => p.capability))).toEqual(used);
  });

  it('every 2.0 RPC of the contract is wired', () => {
    for (const rpc of ['ensure_my_profile', 'accept_terms', 'check_username', 'set_username', 'buy_pack', 'get_my_challenges', 'accept_challenge', 'claim_challenge', 'save_deck', 'delete_deck', 'set_active_deck', 'set_hero', 'get_my_card_backs', 'buy_card_back', 'equip_card_back', 'get_my_match_history']) {
      expect(code, rpc).toContain(`'${rpc}'`);
    }
  });
});
