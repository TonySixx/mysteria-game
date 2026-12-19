/**
 * Wraps the services so the cache stays true: mutations invalidate the resources they change
 * (and write fresh values the server returned), a few reversible changes are optimistic, and a
 * sign-out or user switch clears everything. Screens therefore only call methods and read
 * hooks; they never invalidate by hand (except `refreshAfterMatch`).
 *
 * Every write carries the token of the call that produced it (`ResourceCache.mutation`,
 * `cache.token()`), so an answer that arrives after a user switch, or after a newer answer,
 * is dropped (review H1, H2).
 */
import type { ResourceCache, ResourceTag, WriteToken } from './cache';
import { DataError } from './errors';
import { resources, RESOURCE_KEYS } from './resources';
import type { Services } from './services';
import type { Account, CardBackCollection, Deck, Profile } from './types';

/** After a match the server changed gold, rank/stats, challenge progress, history, maybe card backs. */
export const AFTER_MATCH_TAGS: readonly ResourceTag[] = ['gold', 'profile', 'challenges', 'history', 'leaderboard', 'cards', 'cardBacks'];

function markActive(decks: Deck[], activeId: string | null): Deck[] {
  return decks.map((d) => (d.isActive === (d.id === activeId) ? d : { ...d, isActive: d.id === activeId }));
}

/** The wrapped services plus `dispose()` (drops the session listener; tests and dev tools). */
export interface CachedServices extends Services {
  dispose(): void;
}

/** The documents changed while the prompt was open (`legal_version_mismatch`). */
const isVersionMismatch = (error: unknown) => error instanceof DataError && error.details.reason === 'legal_version_mismatch';

export function withCache(base: Services, cache: ResourceCache): CachedServices {
  let user: string | null | undefined;

  /** Clears the cache when another user (or nobody) is signed in now. */
  const switchUser = (next: string | null) => {
    if (user !== undefined && user !== next) cache.clear();
    user = next;
  };
  const unsubscribe = base.auth.onSessionChange((session) => switchUser(session?.userId ?? null));

  /**
   * A second identical purchase / claim while the first is still running gets the first one's
   * promise (review I12: a double click buys one pack). Keyed per cache generation, so another
   * user never joins a call of the previous one.
   */
  const running = new Map<string, Promise<unknown>>();
  const once = <T>(name: string, action: () => Promise<T>): Promise<T> => {
    const key = `${cache.generation()}:${name}`;
    const existing = running.get(key);
    if (existing) return existing as Promise<T>;
    const promise = action().finally(() => running.delete(key));
    running.set(key, promise);
    return promise;
  };

  /** Writes a balance the server returned (gold resource and the account's copy). */
  const setGold = (gold: number | null, token: WriteToken) => {
    if (gold === null) return;
    cache.set<number>(RESOURCE_KEYS.gold, gold, token);
    const account = cache.read<Account>(RESOURCE_KEYS.account).data;
    if (account) cache.set<Account>(RESOURCE_KEYS.account, { ...account, gold }, token);
  };

  /** Optimistic change of the account and the profile resource together. */
  const optimisticProfile = <R>(change: (p: Profile) => Profile, action: () => Promise<R>): Promise<R> =>
    cache.optimistic<Account, R>(RESOURCE_KEYS.account, (a) => ({ ...a, profile: change(a.profile) }), () => cache.optimistic<Profile, R>(RESOURCE_KEYS.profile, change, action), ['profile']);

  const wrapped: CachedServices = {
    ...base,
    dispose: unsubscribe,
    auth: {
      ...base.auth,
      async signIn(email, password) {
        const session = await base.auth.signIn(email, password);
        switchUser(session.userId);
        // ensure_my_profile must run after every sign-in: start it now (the menu reads it).
        cache.fetch(resources(wrapped).account(), { force: true }).catch(() => undefined);
        return session;
      },
      async signUp(input) {
        const result = await base.auth.signUp(input);
        if (result.session) switchUser(result.session.userId);
        return result;
      },
      acceptLegal(consent) {
        return cache.mutation([], async (token) => {
          try {
            const result = await base.auth.acceptLegal(consent);
            // 2.0: apply the server's record at once (review I5); 1.x: re-read the account.
            const account = cache.read<Account>(RESOURCE_KEYS.account).data;
            const applied = result?.legal != null && account !== undefined && cache.set<Account>(RESOURCE_KEYS.account, { ...account, legal: result.legal }, token);
            if (!applied) cache.invalidate(['profile']);
            return result;
          } catch (error) {
            // The documents changed meanwhile: re-read them so the prompt shows the new version.
            if (isVersionMismatch(error)) cache.invalidate(['profile']);
            throw error;
          }
        });
      },
      async signOut() {
        try {
          await base.auth.signOut();
        } finally {
          user = null;
          cache.clear();
        }
      },
    },
    profile: {
      ...base.profile,
      async getMyAccount() {
        const token = cache.token();
        const account = await base.profile.getMyAccount();
        cache.set<number>(RESOURCE_KEYS.gold, account.gold, token);
        cache.set<Profile>(RESOURCE_KEYS.profile, account.profile, token);
        return account;
      },
      setHero: (heroId) => optimisticProfile((p) => ({ ...p, heroId }), () => base.profile.setHero(heroId)),
      setUsername: (username) => cache.mutation(['profile', 'leaderboard'], () => base.profile.setUsername(username)),
    },
    decks: {
      ...base.decks,
      saveDeck: (input) => cache.mutation(['decks'], () => base.decks.saveDeck(input)),
      deleteDeck: (id) =>
        cache.optimistic<Deck[], Awaited<ReturnType<Services['decks']['deleteDeck']>>>(
          RESOURCE_KEYS.decks,
          (decks) => decks.filter((d) => d.id !== id),
          async (token) => {
            const result = await base.decks.deleteDeck(id);
            cache.set<Deck[]>(RESOURCE_KEYS.decks, (decks) => markActive((decks ?? []).filter((d) => d.id !== id), result.activeDeckId), token);
            return result;
          },
          ['decks'],
        ),
      setActiveDeck: (id) => cache.optimistic<Deck[], void>(RESOURCE_KEYS.decks, (decks) => markActive(decks, id), () => base.decks.setActiveDeck(id), ['decks']),
    },
    store: {
      buyPack: (packId) =>
        once(`buyPack:${packId}`, () =>
          // A pack can drop a card back: the collection is re-read after every purchase.
          cache.mutation(['gold', 'cards', 'profile', 'cardBacks'], async (token) => {
            const purchase = await base.store.buyPack(packId);
            setGold(purchase.goldBalance, token);
            return purchase;
          }),
        ),
    },
    challenges: {
      ...base.challenges,
      accept: (challengeId) => once(`accept:${challengeId}`, () => cache.mutation(['challenges'], () => base.challenges.accept(challengeId))),
      claim: (challengeId) =>
        once(`claim:${challengeId}`, () =>
          // A claim can unlock a card back or move an unlock's progress: re-read the collection too.
          cache.mutation(['challenges', 'gold', 'profile', 'cardBacks'], async (token) => {
            const claim = await base.challenges.claim(challengeId);
            setGold(claim.goldBalance, token);
            return claim;
          }),
        ),
    },
    cosmetics: {
      ...base.cosmetics,
      equipCardBack: (id) =>
        cache.optimistic<CardBackCollection, void>(RESOURCE_KEYS.cardBacks, (c) => ({ ...c, equippedId: id }), () => base.cosmetics.equipCardBack(id), ['cardBacks', 'profile']),
      buyCardBack: (id) =>
        once(`buyCardBack:${id}`, () =>
          cache.mutation(['cardBacks', 'gold', 'profile'], async (token) => {
            const purchase = await base.cosmetics.buyCardBack(id);
            setGold(purchase.goldBalance, token);
            return purchase;
          }),
        ),
    },
  };
  return wrapped;
}
