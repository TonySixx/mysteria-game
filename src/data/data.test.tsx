import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResourceCache } from './cache';
import { DataError } from './errors';
import { useResource } from './react/useResource';
import { RESOURCE_KEYS } from './resources';
import { challengeResetsAt, copiesAddable, usernameProblem, validateDeck } from './rules';
import { legalGateDecision, SessionStore, type LegalGateDecision } from './session';
import { Capabilities } from './supabase/capabilities';
import { toDataError } from './supabase/errorMap';
import { FakeSupabase } from './supabase/fakeSupabase';
import { intervalSeconds } from './supabase/mappers';
import { SupabaseFailure } from './supabase/raw';
import { createSupabaseServices } from './supabase/services';
import type { Account, Deck, Session } from './types';
import { withCache } from './withCache';

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

describe('ResourceCache', () => {
  it('shares one request, serves cached data and refreshes when stale', async () => {
    let now = 1000;
    const cache = new ResourceCache({ now: () => now, defaultStaleMs: 100 });
    const load = vi.fn(async () => 'v');
    const d = { key: 'k', load };
    await Promise.all([cache.fetch(d), cache.fetch(d)]);
    expect(load).toHaveBeenCalledTimes(1);
    cache.ensure(d);
    expect(load).toHaveBeenCalledTimes(1);
    now = 1200;
    cache.ensure(d);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps data on a failed refresh and reports the error', async () => {
    const cache = new ResourceCache();
    await cache.fetch({ key: 'k', load: async () => 1 });
    await expect(cache.fetch({ key: 'k', load: async () => Promise.reject(new DataError('network')) }, { force: true })).rejects.toMatchObject({ code: 'network' });
    expect(cache.read('k')).toMatchObject({ data: 1, status: 'success', error: { code: 'network' } });
  });

  it('drops results of requests that started before clear() or a local write', async () => {
    const cache = new ResourceCache();
    const slow = deferred<number>();
    const pending = cache.fetch({ key: 'k', load: () => slow.promise });
    cache.set('k', 5);
    slow.resolve(1);
    await pending;
    // The local write started later: it stays, and is not overwritten by the older load.
    expect(cache.read('k')).toMatchObject({ data: 5, fetching: false });
    const slow2 = deferred<number>();
    const p2 = cache.fetch({ key: 'k', load: () => slow2.promise }, { force: true });
    cache.clear();
    slow2.resolve(9);
    await p2;
    expect(cache.read('k').status).toBe('idle');
  });

  it('optimistic updates roll back on failure and invalidate afterwards', async () => {
    const cache = new ResourceCache();
    await cache.fetch({ key: 'k', load: async () => 1, tags: ['decks'] });
    await expect(cache.optimistic<number, void>('k', (n) => n + 1, async () => Promise.reject(new DataError('server')), ['decks'])).rejects.toBeInstanceOf(DataError);
    expect(cache.read('k')).toMatchObject({ data: 1, stale: true });
    await cache.optimistic<number, void>('k', (n) => n + 1, async () => undefined);
    expect(cache.read('k').data).toBe(2);
  });
});

describe('useResource', () => {
  it('loads, shares, and reloads after invalidation; null loads nothing', async () => {
    const cache = new ResourceCache();
    let n = 0;
    const descriptor = { key: 'count', load: async () => ++n, tags: ['gold' as const] };
    const { result } = renderHook(() => useResource(descriptor, cache));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(1));
    act(() => cache.invalidate(['gold']));
    await waitFor(() => expect(result.current.data).toBe(2));
    const none = renderHook(() => useResource(null, cache));
    expect(none.result.current).toMatchObject({ status: 'idle', loading: false });
  });

  it('does not retry an error by itself; reload() does', async () => {
    const cache = new ResourceCache();
    const load = vi.fn().mockRejectedValueOnce(new DataError('network')).mockResolvedValue('ok');
    const { result } = renderHook(() => useResource({ key: 'x', load }, cache));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toMatch(/connection/);
    expect(load).toHaveBeenCalledTimes(1);
    await act(() => result.current.reload());
    expect(result.current.data).toBe('ok');
  });
});

describe('withCache', () => {
  function setup() {
    const fake = new FakeSupabase({
      'rpc:buy_pack': { data: { packId: 1, cards: [], goldBalance: 77, cardBack: null } },
      'rpc:set_active_deck': { data: {} },
    });
    const cache = new ResourceCache();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), cache);
    return { fake, cache, services };
  }
  const deck = (id: string, isActive: boolean): Deck => ({ id, name: id, isActive, cards: [], createdAt: null, updatedAt: null });

  it('a purchase writes the new balance and invalidates gold and cards', async () => {
    const { cache, services } = setup();
    await cache.fetch({ key: RESOURCE_KEYS.gold, load: async () => 300, tags: ['gold'] });
    await cache.fetch({ key: RESOURCE_KEYS.cards, load: async () => [], tags: ['cards'] });
    await services.store.buyPack(1);
    expect(cache.read(RESOURCE_KEYS.gold)).toMatchObject({ data: 77, stale: true });
    expect(cache.read(RESOURCE_KEYS.cards).stale).toBe(true);
  });

  it('switching the active deck is optimistic and rolls back on failure', async () => {
    const { cache, services, fake } = setup();
    await cache.fetch({ key: RESOURCE_KEYS.decks, load: async () => [deck('a', true), deck('b', false)], tags: ['decks'] });
    const pending = services.decks.setActiveDeck('b');
    expect(cache.read<Deck[]>(RESOURCE_KEYS.decks).data?.map((d) => d.isActive)).toEqual([false, true]);
    await pending;
    fake.on({ 'rpc:set_active_deck': { error: { code: 'P0001', message: 'deck_size' } } });
    await expect(services.decks.setActiveDeck('a')).rejects.toMatchObject({ code: 'validation' });
    expect(cache.read<Deck[]>(RESOURCE_KEYS.decks).data?.map((d) => d.isActive)).toEqual([false, true]);
  });

  it('sign-out and a user switch clear the cache', async () => {
    const { cache, services, fake } = setup();
    services.auth.onSessionChange(() => undefined);
    await Promise.resolve();
    await cache.fetch({ key: RESOURCE_KEYS.gold, load: async () => 1 });
    fake.user = { id: 'someone-else' };
    fake.emit('SIGNED_IN');
    expect(cache.read(RESOURCE_KEYS.gold).status).toBe('idle');
    await cache.fetch({ key: RESOURCE_KEYS.gold, load: async () => 1 });
    await services.auth.signOut();
    expect(cache.read(RESOURCE_KEYS.gold).status).toBe('idle');
  });
});

describe('session and legal gate record', () => {
  const session: Session = { userId: 'u', email: null, username: null, accessToken: 't', expiresAt: null, acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' };
  const account = (legal: Account['legal']): Account => ({ profile: {} as Account['profile'], gold: 0, legal, created: false, usernameAdjusted: false });
  const legal = (accepted: boolean, termsVersion: string | null) => ({
    accepted,
    termsVersion,
    privacyVersion: termsVersion,
    acceptedAt: null,
    currentTermsVersion: '1.0',
    currentPrivacyVersion: '1.0',
    needsAcceptance: !accepted,
  });

  const decide = (input: Partial<Parameters<typeof legalGateDecision>[0]>) => legalGateDecision({ session, account: undefined, accountFailed: false, source: 'unknown', ...input });
  const info = (d: LegalGateDecision) => (d.state === 'known' ? d.info : null);

  it('uses the server record when it exists and never the editable metadata (D3)', () => {
    expect(info(decide({ account: account(legal(false, null)) }))).toMatchObject({ acceptedTermsVersion: null, server: { needsAcceptance: true, acceptedBefore: false } });
    expect(info(decide({ session: { ...session, acceptedTermsVersion: null }, account: account(legal(true, '1.0')) }))?.server?.needsAcceptance).toBe(false);
    expect(info(decide({ account: account(legal(false, '0.9')) }))).toMatchObject({ acceptedTermsVersion: '0.9', server: { needsAcceptance: true, acceptedBefore: true, termsVersion: '1.0' } });
  });

  it('uses the metadata before 2.0, and waits while the account loads', () => {
    expect(info(decide({ account: account(null) }))).toEqual({ acceptedTermsVersion: '1.0', privacyVersionSeen: '1.0' });
    expect(decide({}).state).toBe('hidden');
    expect(decide({ session: null, account: account(null) }).state).toBe('hidden');
    expect(decide({ recovery: true, account: account(null) }).state).toBe('hidden');
  });

  it('a failed account load falls back to metadata only when the server record is known absent (M2)', () => {
    expect(info(decide({ accountFailed: true, source: 'metadata' }))?.acceptedTermsVersion).toBe('1.0');
    expect(decide({ accountFailed: true, source: 'server' }).state).toBe('unverified');
    expect(decide({ accountFailed: true, source: 'unknown' }).state).toBe('unverified');
  });

  it('SessionStore becomes ready with the restored session', async () => {
    const fake = new FakeSupabase();
    const store = new SessionStore(createSupabaseServices(fake.client).auth);
    const seen: (string | null)[] = [];
    store.subscribe(() => seen.push(store.get().session?.userId ?? null));
    await waitFor(() => expect(store.get().ready).toBe(true));
    expect(store.get().session?.userId).toBe('user-1');
    expect(seen).toEqual(['user-1']);
  });
});

describe('rules', () => {
  it('reports deck issues in the server order', () => {
    const cards = [{ id: 1, rarity: 'legendary' as const }, { id: 2, rarity: 'common' as const }];
    const issues = validateDeck('', [{ cardId: 1, quantity: 2 }, { cardId: 2, quantity: 3 }, { cardId: 99, quantity: 1 }], { cards, owned: new Map([[1, 2]]) });
    expect(issues.map((i) => i.code)).toEqual(['deck_name_invalid', 'unknown_card', 'too_many_copies', 'legendary_limit', 'deck_size', 'card_not_owned', 'card_not_owned']);
  });

  it('copiesAddable respects copies, legendaries, ownership and size', () => {
    const owned = new Map([
      [1, 5],
      [2, 1],
    ]);
    expect(copiesAddable(1, 'common', [], owned)).toBe(2);
    expect(copiesAddable(1, 'legendary', [], owned)).toBe(1);
    expect(copiesAddable(2, 'common', [], owned)).toBe(1);
    expect(copiesAddable(1, 'common', [{ cardId: 3, quantity: 30 }], owned)).toBe(0);
  });

  it('username rules mirror username_problem', () => {
    expect(['', 'ab', 'a'.repeat(21), '_lead', 'bad name', 'Admin', 'admin-x', 'Nyx_the_Seer', 'ai_bot', 'bot-AI'].map(usernameProblem)).toEqual([
      'required',
      'too_short',
      'too_long',
      'invalid_characters',
      'invalid_characters',
      'reserved',
      'reserved',
      'reserved',
      // §8 (df4a9c9): only the whole stripped name counts; "aibot" / "botai" are not reserved words.
      null,
      null,
    ]);
    expect(['Merlin', 'sir-merlin_2', 'Aiden', 'mainframe'].map(usernameProblem)).toEqual([null, null, null, null]);
  });

  it('challenge reset times', () => {
    expect(challengeResetsAt('weekly', '2026-12-01T00:00:00.000Z')).toBe('2026-12-08T00:00:00.000Z');
    expect(challengeResetsAt(null, '2026-12-01T00:00:00.000Z')).toBeNull();
  });
});

describe('error mapping', () => {
  const f = (raw: Record<string, unknown>) => new SupabaseFailure(raw);
  it.each([
    [{ code: 'P0001', message: 'not_enough_gold' }, 'insufficientGold'],
    [{ code: '42501', message: 'not_signed_in' }, 'unauthenticated'],
    [{ code: '42501', message: 'permission denied for table decks' }, 'forbidden'],
    [{ code: 'PGRST301', message: 'JWT expired' }, 'unauthenticated'],
    [{ code: '', message: 'TypeError: Failed to fetch' }, 'network'],
    [{ code: '57014', message: 'timeout' }, 'server'],
    [{ status: 429, message: 'Too many' }, 'rateLimited'],
    [{ name: 'AuthApiError', code: 'over_email_send_rate_limit', status: 429, message: 'x' }, 'rateLimited'],
    [{ name: 'AuthApiError', code: 'email_not_confirmed', status: 400, message: 'Email not confirmed' }, 'emailNotConfirmed'],
    [{ name: 'AuthApiError', code: 'user_already_exists', status: 422, message: 'User already registered' }, 'emailTaken'],
    [{ code: 'P0001', message: 'Legendary cards can only have one copy in deck' }, 'validation'],
  ])('%o → %s', (raw, code) => {
    expect(toDataError(f(raw)).code).toBe(code);
  });

  it('wraps unknown throwables and keeps DataErrors', () => {
    expect(toDataError(new TypeError('Failed to fetch')).code).toBe('network');
    expect(toDataError('weird').code).toBe('unknown');
    const e = new DataError('notFound');
    expect(toDataError(e)).toBe(e);
  });
});

describe('capabilities', () => {
  it('remembers a missing object and checks again later', async () => {
    let now = 0;
    const caps = new Capabilities({ now: () => now, recheckMs: 1000 });
    const modern = vi.fn(async () => Promise.reject(new SupabaseFailure({ code: 'PGRST202', message: 'missing' })));
    const old = vi.fn(async () => 'old');
    expect(await caps.prefer('rpc.x', 'function', modern, old)).toBe('old');
    expect(await caps.prefer('rpc.x', 'function', modern, old)).toBe('old');
    expect(modern).toHaveBeenCalledTimes(1);
    now = 2000;
    await caps.prefer('rpc.x', 'function', modern, old);
    expect(modern).toHaveBeenCalledTimes(2);
  });

  it('looks again when the old path of a cached-absent capability is refused (release migration landed)', async () => {
    const caps = new Capabilities();
    caps.markAbsent('rpc.z');
    const refused = new SupabaseFailure({ code: '42501', message: 'permission denied for table decks' });
    expect(await caps.prefer('rpc.z', 'function', async () => 'new', async () => Promise.reject(refused))).toBe('new');
    expect(caps.state('rpc.z')).toBe('present');
    caps.markAbsent('rpc.z');
    const stillMissing = async () => Promise.reject(new SupabaseFailure({ code: 'PGRST202', message: 'missing' }));
    await expect(caps.prefer('rpc.z', 'function', stillMissing, async () => Promise.reject(refused))).rejects.toBe(refused);
    expect(caps.state('rpc.z')).toBe('absent');
  });

  it('errors raised inside an existing function are not "missing"', async () => {
    const caps = new Capabilities();
    await expect(caps.prefer('rpc.y', 'function', async () => Promise.reject(new SupabaseFailure({ code: 'P0001', message: 'deck_size' })), async () => 'old')).rejects.toBeInstanceOf(SupabaseFailure);
    expect(caps.state('rpc.y')).toBe('unknown');
  });
});

describe('intervalSeconds', () => {
  it.each([
    ['00:05:23', 323],
    ['00:05:23.6', 324],
    ['1 day 02:00:00', 93600],
    ['-00:00:05', -5],
    ['3 mins 4 secs', 184],
    ['PT1H2M3S', 3723],
    [42, 42],
    ['nonsense', null],
    [null, null],
  ])('%s → %s', (input, seconds) => {
    expect(intervalSeconds(input)).toBe(seconds);
  });
});
