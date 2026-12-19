/**
 * Wraps the services so the cache stays true: mutations invalidate the resources they change
 * (and write fresh values the server returned), a few reversible changes are optimistic, and a
 * sign-out or user switch clears everything. Screens therefore only call methods and read
 * hooks; they never invalidate by hand (except `refreshAfterMatch`).
 */
import type { ResourceCache, ResourceTag } from './cache';
import { resources, RESOURCE_KEYS } from './resources';
import type { Services } from './services';
import type { Account, CardBackCollection, Deck, Profile } from './types';

/** After a match the server changed gold, rank/stats, challenge progress, history, maybe card backs. */
export const AFTER_MATCH_TAGS: readonly ResourceTag[] = ['gold', 'profile', 'challenges', 'history', 'leaderboard', 'cards', 'cardBacks'];

function markActive(decks: Deck[], activeId: string | null): Deck[] {
  return decks.map((d) => (d.isActive === (d.id === activeId) ? d : { ...d, isActive: d.id === activeId }));
}

export function withCache(base: Services, cache: ResourceCache): Services {
  let user: string | null | undefined;

  /** Clears the cache when another user (or nobody) is signed in now. */
  const switchUser = (next: string | null) => {
    if (user !== undefined && user !== next) cache.clear();
    user = next;
  };
  base.auth.onSessionChange((session) => switchUser(session?.userId ?? null));

  const invalidateAfter = async <T>(tags: readonly ResourceTag[], action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } finally {
      cache.invalidate(tags);
    }
  };

  const setGold = (gold: number | null) => {
    if (gold === null) return;
    cache.set<number>(RESOURCE_KEYS.gold, gold);
    const account = cache.read<Account>(RESOURCE_KEYS.account).data;
    if (account) cache.set<Account>(RESOURCE_KEYS.account, { ...account, gold });
  };

  /** Optimistic change of the account and the profile resource together. */
  const optimisticProfile = <R>(change: (p: Profile) => Profile, action: () => Promise<R>): Promise<R> =>
    cache.optimistic<Account, R>(RESOURCE_KEYS.account, (a) => ({ ...a, profile: change(a.profile) }), () => cache.optimistic<Profile, R>(RESOURCE_KEYS.profile, change, action), ['profile']);

  const wrapped: Services = {
    ...base,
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
      async acceptLegal(consent) {
        return invalidateAfter(['profile'], () => base.auth.acceptLegal(consent));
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
        const account = await base.profile.getMyAccount();
        cache.set<number>(RESOURCE_KEYS.gold, account.gold);
        cache.set<Profile>(RESOURCE_KEYS.profile, account.profile);
        return account;
      },
      setHero: (heroId) => optimisticProfile((p) => ({ ...p, heroId }), () => base.profile.setHero(heroId)),
      setUsername: (username) => invalidateAfter(['profile', 'leaderboard'], () => base.profile.setUsername(username)),
    },
    decks: {
      ...base.decks,
      saveDeck: (input) => invalidateAfter(['decks'], () => base.decks.saveDeck(input)),
      deleteDeck: (id) =>
        cache.optimistic<Deck[], Awaited<ReturnType<Services['decks']['deleteDeck']>>>(
          RESOURCE_KEYS.decks,
          (decks) => decks.filter((d) => d.id !== id),
          async () => {
            const result = await base.decks.deleteDeck(id);
            cache.set<Deck[]>(RESOURCE_KEYS.decks, (decks) => markActive((decks ?? []).filter((d) => d.id !== id), result.activeDeckId));
            return result;
          },
          ['decks'],
        ),
      setActiveDeck: (id) => cache.optimistic<Deck[], void>(RESOURCE_KEYS.decks, (decks) => markActive(decks, id), () => base.decks.setActiveDeck(id), ['decks']),
    },
    store: {
      async buyPack(packId) {
        return invalidateAfter(['gold', 'cards', 'profile'], async () => {
          const purchase = await base.store.buyPack(packId);
          setGold(purchase.goldBalance);
          if (purchase.cardBack) cache.invalidate(['cardBacks']);
          return purchase;
        });
      },
    },
    challenges: {
      ...base.challenges,
      accept: (challengeId) => invalidateAfter(['challenges'], () => base.challenges.accept(challengeId)),
      async claim(challengeId) {
        return invalidateAfter(['challenges', 'gold', 'profile'], async () => {
          const claim = await base.challenges.claim(challengeId);
          setGold(claim.goldBalance);
          if (claim.unlockedCardBacks.length) cache.invalidate(['cardBacks']);
          return claim;
        });
      },
    },
    cosmetics: {
      ...base.cosmetics,
      equipCardBack: (id) =>
        cache.optimistic<CardBackCollection, void>(RESOURCE_KEYS.cardBacks, (c) => ({ ...c, equippedId: id }), () => base.cosmetics.equipCardBack(id), ['cardBacks', 'profile']),
      async buyCardBack(id) {
        return invalidateAfter(['cardBacks', 'gold', 'profile'], async () => {
          const purchase = await base.cosmetics.buyCardBack(id);
          setGold(purchase.goldBalance);
          return purchase;
        });
      },
    },
  };
  return wrapped;
}
