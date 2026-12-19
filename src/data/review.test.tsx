/**
 * The independent review's reproductions (remake-design/handover/review-data.md), adopted into
 * the suite. "DEFECT …" tests failed on 47d3e83 and pass with the fixes; "INFO …" tests now
 * assert the changed behaviour. Deviations from the reviewer's file are marked "ADAPTED".
 * Only the scriptable fake is used; nothing talks to Supabase.
 */
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { StrictMode, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setServices } from './index';
import { ResourceCache } from './cache';
import { DataError } from './errors';
import { useResource } from './react/useResource';
import { RESOURCE_KEYS, resources } from './resources';
import { copiesAddable, deckNameProblem, usernameProblem, validateDeck } from './rules';
import { Capabilities, isMissingObject } from './supabase/capabilities';
import { toDataError } from './supabase/errorMap';
import { FakeSupabase, raise, type FakeReply, type FakeRoute } from './supabase/fakeSupabase';
import { SupabaseFailure } from './supabase/raw';
import { createSupabaseServices } from './supabase/services';
import type { Account, Profile } from './types';
import { withCache } from './withCache';
import { CHECK_FAILED_RETRY, CHECK_FAILED_TITLE, PROMPT_TITLE } from '../legal/copy';
import { LegalGate } from '../legal/LegalGate';
import { PRIVACY_VERSION, TERMS_VERSION } from '../legal/versions';

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((a) => {
    resolve = a;
  });
  return { promise, resolve };
};
const flush = () => new Promise((r) => setTimeout(r, 0));

const legalJson = (accepted: boolean, current = TERMS_VERSION) => ({
  accepted,
  termsVersion: accepted ? current : null,
  privacyVersion: accepted ? PRIVACY_VERSION : null,
  acceptedAt: null,
  currentTermsVersion: current,
  currentPrivacyVersion: PRIVACY_VERSION,
  needsAcceptance: !accepted,
});
const accountJson = (id: string, username: string, gold: number, legal = legalJson(true)) => ({
  data: { profile: { id, username, rank: 1000, wins: 0, losses: 0, draws: 0, totalGames: 0, heroId: 1, cardBackId: 1, createdAt: null }, gold, legal, created: false, usernameAdjusted: false },
});

// ---------------------------------------------------------------------------------------------
describe('cache across users (sign-out → sign-in as someone else)', () => {
  it('DEFECT R1: a slow ensure_my_profile of user A, answered after B signed in, puts A’s profile and gold into B’s cache', async () => {
    const slowA = deferred<FakeReply>();
    const fake = new FakeSupabase({}, { user: { id: 'user-A', email: 'a@example.com', user_metadata: {} } });
    fake.on({
      'rpc:ensure_my_profile': () => (fake.user?.id === 'user-A' ? slowA.promise : accountJson('user-B', 'Bob', 50)),
    });
    const cache = new ResourceCache();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), cache);
    await flush(); // INITIAL_SESSION → user A
    // A's menu loads the account (slow network)
    cache.fetch(resources(services).account()).catch(() => undefined);
    await flush();
    await services.auth.signOut();
    fake.user = { id: 'user-B', email: 'b@example.com', user_metadata: {} };
    await services.auth.signIn('b@example.com', 'secret1');
    await flush();
    expect(cache.read<Profile>(RESOURCE_KEYS.profile).data?.username).toBe('Bob');
    // A's answer finally arrives
    slowA.resolve(accountJson('user-A', 'Alice', 9999));
    await flush();
    await flush();
    const profile = cache.read<Profile>(RESOURCE_KEYS.profile);
    const gold = cache.read<number>(RESOURCE_KEYS.gold);
    // B must still see B's data
    expect({ username: profile.data?.username, gold: gold.data }).toEqual({ username: 'Bob', gold: 50 });
  });

  it('DEFECT R1b: a pack bought by A that answers after B signed in writes A’s balance as B’s gold', async () => {
    const slowBuy = deferred<FakeReply>();
    const fake = new FakeSupabase({ 'rpc:buy_pack': () => slowBuy.promise }, { user: { id: 'user-A', user_metadata: {} } });
    fake.on({ 'rpc:ensure_my_profile': () => accountJson(fake.user?.id ?? '?', fake.user?.id ?? '?', 50) });
    const cache = new ResourceCache();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), cache);
    await flush();
    services.store.buyPack(1).catch(() => undefined);
    await flush();
    await services.auth.signOut();
    fake.user = { id: 'user-B', user_metadata: {} };
    await services.auth.signIn('b@example.com', 'secret1');
    await flush();
    expect(cache.read<number>(RESOURCE_KEYS.gold).data).toBe(50);
    slowBuy.resolve({ data: { packId: 1, cards: [], goldBalance: 9999, cardBack: null } });
    await flush();
    await flush();
    expect(cache.read<number>(RESOURCE_KEYS.gold).data).toBe(50);
  });
});

// ---------------------------------------------------------------------------------------------
describe('useResource refresh semantics', () => {
  it('DEFECT R2: an invalidation during the first load leaves the hook loading forever', async () => {
    const cache = new ResourceCache();
    const first = deferred<number>();
    let calls = 0;
    const load = vi.fn(() => (++calls === 1 ? first.promise : Promise.resolve(2)));
    const { result } = renderHook(() => useResource({ key: 'gold:mine', load, tags: ['gold'] }, cache));
    expect(result.current.loading).toBe(true);
    act(() => cache.invalidate(['gold'])); // e.g. refreshAfterMatch() or a purchase while the screen loads
    await act(async () => {
      first.resolve(1);
      await flush();
    });
    await act(flush);
    // expected: the hook reloads (data 2) — observed: still loading, one call
    expect({ loading: result.current.loading, data: result.current.data, calls: load.mock.calls.length }).toEqual({ loading: false, data: 2, calls: 2 });
  });

  it('DEFECT R2b: refreshAfterMatch() twice within one round trip → the pre-match gold stays on screen', async () => {
    const reads: Array<ReturnType<typeof deferred<number>>> = [];
    const cache = new ResourceCache();
    const load = vi.fn(() => {
      const d = deferred<number>();
      reads.push(d);
      return d.promise;
    });
    const { result } = renderHook(() => useResource({ key: 'gold:mine', load, tags: ['gold'] }, cache));
    await act(async () => {
      reads[0].resolve(300);
      await flush();
    });
    expect(result.current.data).toBe(300);
    act(() => cache.invalidate(['gold'])); // match ended (e.g. gameEnded)
    act(() => cache.invalidate(['gold'])); // a second caller (results screen / reconnect) before the re-read returned
    await act(async () => {
      for (const r of reads) r.resolve(350); // server: 300 + 50 match reward
      await flush();
      await flush();
    });
    expect({ gold: result.current.data, stale: result.current.stale, loads: load.mock.calls.length }).toMatchObject({ gold: 350, stale: false });
  });

  it('DEFECT R3: two overlapping purchases answering out of order leave the older balance on screen (gold resource never reloads)', async () => {
    const buy1 = deferred<FakeReply>();
    const buy2 = deferred<FakeReply>();
    const goldReads: Array<ReturnType<typeof deferred<FakeReply>>> = [];
    let n = 0;
    const fake = new FakeSupabase({
      'rpc:buy_pack': () => (++n === 1 ? buy1.promise : buy2.promise),
      'select:player_currency': () => {
        const d = deferred<FakeReply>();
        goldReads.push(d);
        return d.promise;
      },
    });
    const cache = new ResourceCache();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), cache);
    cache.set<number>(RESOURCE_KEYS.gold, 300); // loaded earlier
    const { result } = renderHook(() => useResource(resources(services).gold(), cache));
    await act(flush);
    // double click: two purchases in flight (server: 300 → 200 → 100)
    // ADAPTED: two different packs — a second identical call joins the first one (review I12).
    const p1 = services.store.buyPack(1);
    const p2 = services.store.buyPack(2);
    await act(async () => {
      buy2.resolve({ data: { packId: 1, cards: [], goldBalance: 100, cardBack: null } });
      await p2;
      await flush();
    });
    // the invalidation started a gold re-read; it is still in flight when the older answer lands
    await act(async () => {
      buy1.resolve({ data: { packId: 1, cards: [], goldBalance: 200, cardBack: null } });
      await p1;
      await flush();
    });
    await act(async () => {
      for (const r of goldReads) r.resolve({ data: [{ gold_amount: 100 }] });
      await flush();
      await flush();
    });
    // the wallet really holds 100
    expect({ gold: result.current.data, stale: result.current.stale }).toEqual({ gold: 100, stale: false });
  });

  it('DEFECT R4: an older forced fetch resolving after a newer one overwrites the newer data', async () => {
    const cache = new ResourceCache();
    const older = deferred<string>();
    const newer = deferred<string>();
    const p1 = cache.fetch({ key: 'k', load: () => older.promise });
    const p2 = cache.fetch({ key: 'k', load: () => newer.promise }, { force: true }); // e.g. reload()
    newer.resolve('new');
    await p2;
    older.resolve('old');
    await p1;
    expect(cache.read('k').data).toBe('new');
  });

  it('DEFECT R5: a resource whose first load failed is not reloaded by invalidation (cards stay in error after a purchase)', async () => {
    const cache = new ResourceCache();
    const load = vi.fn().mockRejectedValueOnce(new DataError('network')).mockResolvedValue(['card']);
    const { result } = renderHook(() => useResource({ key: 'cards:mine', load, tags: ['cards'] }, cache));
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => cache.invalidate(['cards']));
    await act(flush);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('OK: StrictMode mounts load once and share the request', async () => {
    const cache = new ResourceCache();
    const load = vi.fn(async () => 1);
    const wrapper = ({ children }: { children: React.ReactNode }) => createElement(StrictMode, null, children);
    const { result } = renderHook(() => useResource({ key: 'x', load }, cache), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(1));
    expect(load).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------------------------
describe('capabilities around the lock-down (b20)', () => {
  it('DEFECT R6: after b20 a client that cached “buy_pack absent” gets “You can’t do that” for up to 10 min', async () => {
    let lockedDown = false;
    const fake = new FakeSupabase({
      'rpc:buy_pack': () => (lockedDown ? { data: { packId: 1, cards: [], goldBalance: 5, cardBack: null } } : raise('permission denied for function buy_pack', '42501')),
      'rpc:purchase_card_pack': () => (lockedDown ? raise('permission denied for function purchase_card_pack', '42501') : { data: [] }),
      'select:player_cards': { data: [] },
      'select:player_currency': { data: [{ gold_amount: 10 }] },
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    await s.store.buyPack(1); // before b20: falls back to purchase_card_pack
    lockedDown = true; // owner runs b20
    const result = await s.store.buyPack(1).then(
      (r) => r.goldBalance,
      (e: DataError) => `${e.code}: ${e.message}`,
    );
    expect(result).toBe(5);
  });

  it('OK: “permission denied for function” before b20 falls back (amended BACKEND-DESIGN)', async () => {
    const fake = new FakeSupabase({
      'rpc:claim_challenge': raise('permission denied for function claim_challenge', '42501'),
      'update:player_challenges': { data: [{ challenge_id: 3, challenge: { reward_gold: 100, reset_period: 'daily' } }] },
      'rpc:award_challenge_completion': { data: null },
      'select:player_currency': { data: [{ gold_amount: 600 }] },
    });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(await s.challenges.claim(3)).toMatchObject({ gold: 100, goldBalance: 600 });
  });
});

// ---------------------------------------------------------------------------------------------
describe('transitional account completion', () => {
  it('DEFECT R7: two overlapping first loads (sign-up + menu) of a profile-less account: one fails with “conflict”', async () => {
    let profileRow: Record<string, unknown> | null = null;
    const fake = new FakeSupabase(
      {
        'select:profiles': () => ({ data: profileRow ? [profileRow] : [] }),
        'rpc:create_profile': (call) => {
          if (profileRow) return raise('duplicate key value violates unique constraint "profiles_pkey"', '23505');
          profileRow = { id: 'user-new', username: call.args?.user_username, rank: 1000 };
          return { data: [profileRow] };
        },
        'select:decks': { data: [] },
        'select:cards': { data: [] },
        'select:player_cards': { data: [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 15, 32, 38, 39, 45].map((card_id) => ({ card_id, quantity: 2 })) },
        'insert:decks': { data: [{ id: 'deck-1' }] },
        'insert:deck_cards': { data: null },
        'update:decks': { data: null },
        'select:player_currency': { data: [{ gold_amount: 500 }] },
      },
      { user: { id: 'user-new', user_metadata: { username: 'Newbie' } } },
    );
    const s = createSupabaseServices(fake.client, new Capabilities());
    const results = await Promise.allSettled([s.profile.getMyAccount(), s.profile.getMyAccount()]);
    const summary = results.map((r) => (r.status === 'fulfilled' ? 'ok' : `${(r.reason as DataError).code}`));
    expect(summary).toEqual(['ok', 'ok']);
  });
});

// ---------------------------------------------------------------------------------------------
describe('legal gate (connected)', () => {
  afterEach(() => setServices(null));
  const mount = (routes: Record<string, FakeRoute>, meta: Record<string, unknown>) => {
    const fake = new FakeSupabase({ 'select:profiles': { data: [{ id: 'user-1', username: 'Merlin' }] }, 'select:player_currency': { data: [{ gold_amount: 1 }] }, ...routes }, { user: { id: 'user-1', user_metadata: meta } });
    setServices(createSupabaseServices(fake.client, new Capabilities()), { cached: true });
    render(createElement(LegalGate));
  };
  const acceptedMeta = { legal: { terms_version: TERMS_VERSION }, privacy_version_seen: PRIVACY_VERSION };

  it('DEFECT R8: 2.0 backend, server says NOT accepted, ensure_my_profile fails once → the editable metadata lets the player in', async () => {
    let calls = 0;
    // 1st call: network failure; the 2.0 function exists (it answered before in this session would be typical)
    mount({ 'rpc:ensure_my_profile': () => (++calls === 1 ? { error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 } : accountJson('user-1', 'Merlin', 1, legalJson(false))) }, acceptedMeta);
    await act(async () => {
      await flush();
      await flush();
    });
    // ADAPTED: the gate blocks with "can't verify — try again / log out" (never the metadata) …
    expect(screen.getByRole('alertdialog', { name: CHECK_FAILED_TITLE })).toBeInTheDocument();
    await act(async () => {
      screen.getByRole('button', { name: CHECK_FAILED_RETRY }).click();
      await flush();
      await flush();
    });
    // … and shows the prompt once the server's record could be read.
    expect(screen.queryByRole('dialog', { name: PROMPT_TITLE })).not.toBeNull();
  });

  it('DEFECT R9: version skew — server current Terms 1.1 accepted (needsAcceptance=false) but client TERMS_VERSION 1.0 → prompt that can never succeed', async () => {
    mount({ 'rpc:ensure_my_profile': accountJson('user-1', 'Merlin', 1, legalJson(true, '1.1')) }, {});
    await act(async () => {
      await flush();
      await flush();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // Suspected from reading (trap cleanup before inert cleanup); the run disproved it — passes on 47d3e83.
  it('OK R15: after accepting, focus is restored only after the page is no longer inert (connected gate has no children)', async () => {
    const menu = document.createElement('main');
    const play = document.createElement('button');
    play.textContent = 'Play';
    menu.append(play);
    document.body.append(menu);
    play.focus();
    const restoreTargets: Array<{ el: string; inertAtCall: boolean }> = [];
    const original = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
      if (this === play) restoreTargets.push({ el: 'Play', inertAtCall: this.closest('[inert]') !== null });
      return original.call(this, options);
    };
    try {
      const { LegalGateView } = await import('../legal/LegalGateView');
      const view = render(createElement(LegalGateView, { session: { acceptedTermsVersion: null, privacyVersionSeen: null }, onAccept: async () => undefined, onPrivacySeen: () => undefined, onSignOut: () => undefined }));
      expect(menu.inert).toBe(true);
      view.unmount(); // e.g. accepted, or the session ended
      expect(menu.inert).toBe(false);
      // In a browser focus() on an inert element is a no-op: the restore must happen after `inert` is removed.
      expect(restoreTargets).toEqual([{ el: 'Play', inertAtCall: false }]);
    } finally {
      HTMLElement.prototype.focus = original;
      menu.remove();
    }
  });

  it('OK (by design?): while ensure_my_profile is pending no gate is shown — the menu is usable meanwhile', async () => {
    const never = deferred<FakeReply>();
    mount({ 'rpc:ensure_my_profile': () => never.promise }, {});
    await act(async () => {
      await flush();
      await flush();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe('rules mirror vs username_problem / save_deck', () => {
  it('OK: adversarial usernames', () => {
    const cases: Array<[string, ReturnType<typeof usernameProblem>]> = [
      ['', 'required'],
      ['ab', 'too_short'],
      ['abc', null],
      ['a'.repeat(20), null],
      ['a'.repeat(21), 'too_long'],
      ['_abc', 'invalid_characters'],
      ['-abc', 'invalid_characters'],
      ['abc_', null],
      ['ab c', 'invalid_characters'],
      [' abc', 'invalid_characters'],
      ['abc\n', 'invalid_characters'],
      ['Ａｄｍｉｎ', 'invalid_characters'], // fullwidth
      ['аdmin', 'invalid_characters'], // Cyrillic a
      ['admın', 'invalid_characters'], // dotless i
      ['Tomáš', 'invalid_characters'],
      ['ADMIN', 'reserved'],
      ['AdMiNiStRaToR', 'reserved'],
      ['admin_1', 'reserved'],
      ['Mysteria-Fan', 'reserved'],
      ['sistermaren', 'reserved'],
      ['Sister_Maren', 'reserved'],
      ['sister-maren', 'reserved'], // a10 username_problem(): compared without digits, "_" and "-"
      ['ai-x', null], // §8 (df4a9c9): no ai- / -ai affix rule any more (Ai-Lin)
      ['x_AI', null],
      ['aix', null],
      ['xai', null],
      ['a\u0301bc', 'invalid_characters'], // combining mark
      ['😀😀😀', 'invalid_characters'],
      ['ab😀', 'invalid_characters'],
    ];
    for (const [name, code] of cases) expect([name, usernameProblem(name)]).toEqual([name, code]);
  });

  it('OK: deck names (trim, 1–40 code points, control chars)', () => {
    expect(deckNameProblem('   ')).toBe('deck_name_invalid');
    expect(deckNameProblem(' a ')).toBeNull();
    expect(deckNameProblem('x'.repeat(40))).toBeNull();
    expect(deckNameProblem('x'.repeat(41))).toBe('deck_name_invalid');
    expect(deckNameProblem('😀'.repeat(40))).toBeNull(); // 40 code points = char_length 40
    expect(deckNameProblem('a\tb')).toBe('deck_name_invalid');
    expect(deckNameProblem('a\u0085b')).toBe('deck_name_invalid'); // C1 (stricter than a C-locale server)
  });

  it('INFO R10 (fixed): names a non-C-locale server may refuse are refused by the client too', () => {
    // glibc en_US.UTF-8: U+2028/U+2029 are cntrl; ICU: also Cf (U+200B, U+202E, U+00AD)
    expect(['a\u2028b', 'a\u202Eb', 'a\u200Bb', 'a\u00ADb'].map(deckNameProblem)).toEqual(Array(4).fill('deck_name_invalid'));
  });

  it('OK: validateDeck / copiesAddable edge cases', () => {
    const cards = [
      { id: 1, rarity: 'legendary' as const },
      { id: 2, rarity: 'common' as const },
    ];
    const owned = new Map([
      [1, 3],
      [2, 2],
    ]);
    expect(copiesAddable(1, 'legendary', [{ cardId: 1, quantity: 1 }], owned)).toBe(0);
    expect(copiesAddable(2, 'common', [{ cardId: 2, quantity: 1 }, { cardId: 2, quantity: 1 }], owned)).toBe(0); // duplicates merged
    expect(copiesAddable(2, 'common', [{ cardId: 9, quantity: 29 }], owned)).toBe(1); // deck-size cap
    expect(copiesAddable(2, 'common', [{ cardId: 2, quantity: 5 }], owned)).toBe(0); // over the limit → 0, never negative
    expect(validateDeck('d', [{ cardId: 2, quantity: 0 }], { cards, owned }).map((i) => i.code)).toEqual(['deck_size']);
  });

  it('INFO R11 (fixed): validateDeck refuses fractional quantities like save_deck (invalid_cards)', () => {
    const cards = Array.from({ length: 16 }, (_, i) => ({ id: i + 1, rarity: 'common' as const }));
    const owned = new Map(cards.map((c) => [c.id, 2]));
    const list = [...Array.from({ length: 13 }, (_, i) => ({ cardId: i + 1, quantity: 2 })), { cardId: 14, quantity: 1.5 }, { cardId: 15, quantity: 1.5 }, { cardId: 16, quantity: 1 }];
    expect(validateDeck('d', list, { cards, owned }).map((i) => i.code)).toEqual(['invalid_cards']);
  });
});

// ---------------------------------------------------------------------------------------------
describe('error mapping (every rejection presentable)', () => {
  const f = (raw: Record<string, unknown>) => toDataError(new SupabaseFailure(raw));
  it('OK: network/abort/5xx/null shapes', () => {
    expect(f({ code: '', message: 'AbortError: The user aborted a request.', status: 0 }).code).toBe('network');
    expect(f({ code: '', message: 'FetchError: request timed out', status: 0 }).code).toBe('network');
    expect(f({ message: 'upstream', status: 503 }).code).toBe('server');
    expect(f({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }).code).toBe('network');
    expect(toDataError(null).message).toBe('Something went wrong. Please try again.');
    expect(toDataError(new TypeError("Cannot read properties of undefined (reading 'error')")).code).toBe('unknown');
  });

  it('INFO R12 (fixed): server codes without a message are mapped; 42883 counts as a missing function', () => {
    expect(f({ code: 'P0001', message: 'profile_create_failed' }).code).toBe('server');
    expect(f({ name: 'AuthApiError', code: 'refresh_token_already_used', status: 400, message: 'Invalid Refresh Token: Already Used' }).code).toBe('unauthenticated');
    const undefinedFunction = new SupabaseFailure({ code: '42883', message: 'function public.buy_pack(p_pack_id => integer) does not exist' });
    expect(toDataError(undefinedFunction).code).toBe('unavailable');
    expect(isMissingObject(undefinedFunction, 'function')).toBe(true);
  });

  it('INFO R13 (fixed): the refined 23505 mapping reaches the services (per-method error context)', async () => {
    expect(toDataError(new SupabaseFailure({ code: '23505', message: 'dup' }), 'session').code).toBe('conflict');
    expect(toDataError(new SupabaseFailure({ code: '23505', message: 'dup' }), 'signUp').code).toBe('usernameTaken');
    const fake = new FakeSupabase({ 'rpc:set_username': raise('duplicate key value violates unique constraint "profiles_username_lower"', '23505') });
    const s = createSupabaseServices(fake.client, new Capabilities());
    expect(await s.profile.setUsername('Merlin2').catch((e: DataError) => e.code)).toBe('usernameTaken');
  });
});

// ---------------------------------------------------------------------------------------------
describe('withCache bookkeeping', () => {
  it('OK: refreshAfterMatch tags mark account/profile/gold/cards/challenges/history/leaderboard/cardBacks stale', async () => {
    const cache = new ResourceCache();
    const keys = ['account:mine', 'profile:mine', 'gold:mine', 'cards:mine', 'challenges:board', 'cardBacks:mine', 'leaderboard:rank:default', 'history:0:10', 'decks:mine', 'catalog:cards'];
    const tags: Record<string, ('profile' | 'gold' | 'cards' | 'challenges' | 'cardBacks' | 'leaderboard' | 'history' | 'decks' | 'catalog')[]> = {
      'account:mine': ['profile', 'gold'],
      'profile:mine': ['profile'],
      'gold:mine': ['gold'],
      'cards:mine': ['cards'],
      'challenges:board': ['challenges'],
      'cardBacks:mine': ['cardBacks'],
      'leaderboard:rank:default': ['leaderboard'],
      'history:0:10': ['history'],
      'decks:mine': ['decks'],
      'catalog:cards': ['catalog'],
    };
    for (const key of keys) await cache.fetch({ key, load: async () => 1, tags: tags[key] });
    const { AFTER_MATCH_TAGS } = await import('./withCache');
    cache.invalidate(AFTER_MATCH_TAGS);
    expect(Object.fromEntries(keys.map((k) => [k, cache.read(k).stale]))).toEqual({
      'account:mine': true,
      'profile:mine': true,
      'gold:mine': true,
      'cards:mine': true,
      'challenges:board': true,
      'cardBacks:mine': true,
      'leaderboard:rank:default': true,
      'history:0:10': true,
      'decks:mine': false,
      'catalog:cards': false,
    });
  });

  it('INFO R14 (fixed): acceptLegal (2.0) applies the <legal> object accept_terms returns', async () => {
    const fake = new FakeSupabase({ 'rpc:accept_terms': { data: legalJson(true) }, 'rpc:ensure_my_profile': accountJson('user-1', 'Merlin', 1, legalJson(false)) });
    const cache = new ResourceCache();
    const services = withCache(createSupabaseServices(fake.client, new Capabilities()), cache);
    await cache.fetch(resources(services).account());
    await services.auth.acceptLegal({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, ageConfirmed: true });
    const account = cache.read<Account>(RESOURCE_KEYS.account);
    expect(account.data?.legal?.needsAcceptance).toBe(false);
  });
});
