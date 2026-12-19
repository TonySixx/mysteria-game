/**
 * Cache descriptors of every readable resource (keys, invalidation tags, freshness). Screens use
 * them through the hooks in `data/react/hooks.ts`; mutations in `withCache` invalidate by tag.
 */
import type { ResourceDescriptor } from './cache';
import type { Services } from './services';
import type {
  Account,
  CardBackCollection,
  CardDef,
  CardPack,
  Challenge,
  ChallengeBoard,
  Deck,
  Features,
  HeroDef,
  LeaderboardPage,
  LeaderboardQuery,
  MatchRecord,
  OwnedCard,
  Page,
  Profile,
} from './types';

const CATALOG_STALE_MS = 10 * 60_000;

/** Services without a feature service (hand-made fakes): what the 1.x backend offers. */
const FALLBACK_FEATURES: Features = { buyPacks: true, claimChallenges: true, buyCardBacks: false, equipCardBacks: false, changeUsername: false };

export const RESOURCE_KEYS = {
  account: 'account:mine',
  profile: 'profile:mine',
  gold: 'gold:mine',
  cards: 'cards:mine',
  decks: 'decks:mine',
  challengeBoard: 'challenges:board',
  cardBacks: 'cardBacks:mine',
  catalogCards: 'catalog:cards',
  heroes: 'catalog:heroes',
  packs: 'catalog:packs',
  challenges: 'catalog:challenges',
  features: 'features:mine',
} as const;

export function resources(services: Services) {
  return {
    account: (): ResourceDescriptor<Account> => ({ key: RESOURCE_KEYS.account, load: () => services.profile.getMyAccount(), tags: ['profile', 'gold'] }),
    profile: (): ResourceDescriptor<Profile> => ({ key: RESOURCE_KEYS.profile, load: () => services.profile.getMyProfile(), tags: ['profile'] }),
    gold: (): ResourceDescriptor<number> => ({ key: RESOURCE_KEYS.gold, load: () => services.collection.getMyGold(), tags: ['gold'] }),
    cards: (): ResourceDescriptor<OwnedCard[]> => ({ key: RESOURCE_KEYS.cards, load: () => services.collection.getMyCards(), tags: ['cards'] }),
    decks: (): ResourceDescriptor<Deck[]> => ({ key: RESOURCE_KEYS.decks, load: () => services.decks.getMyDecks(), tags: ['decks'] }),
    challengeBoard: (): ResourceDescriptor<ChallengeBoard> => ({ key: RESOURCE_KEYS.challengeBoard, load: () => services.challenges.getBoard(), tags: ['challenges'] }),
    cardBacks: (): ResourceDescriptor<CardBackCollection> => ({ key: RESOURCE_KEYS.cardBacks, load: () => services.cosmetics.getMyCardBacks(), tags: ['cardBacks'] }),
    catalogCards: (): ResourceDescriptor<CardDef[]> => ({ key: RESOURCE_KEYS.catalogCards, load: () => services.catalog.getCards(), tags: ['catalog'], staleMs: CATALOG_STALE_MS }),
    heroes: (): ResourceDescriptor<HeroDef[]> => ({ key: RESOURCE_KEYS.heroes, load: () => services.catalog.getHeroes(), tags: ['catalog'], staleMs: CATALOG_STALE_MS }),
    packs: (): ResourceDescriptor<CardPack[]> => ({ key: RESOURCE_KEYS.packs, load: () => services.catalog.getPacks(), tags: ['catalog'], staleMs: CATALOG_STALE_MS }),
    challenges: (): ResourceDescriptor<Challenge[]> => ({ key: RESOURCE_KEYS.challenges, load: () => services.catalog.getChallenges(), tags: ['catalog'], staleMs: CATALOG_STALE_MS }),
    features: (): ResourceDescriptor<Features> => ({ key: RESOURCE_KEYS.features, load: () => (services.features ? services.features.getFeatures() : Promise.resolve(FALLBACK_FEATURES)), tags: ['cardBacks'], staleMs: CATALOG_STALE_MS }),
    leaderboard: (query: LeaderboardQuery): ResourceDescriptor<LeaderboardPage> => ({
      key: `leaderboard:${query.sort}:${query.direction ?? 'default'}`,
      load: () => services.leaderboard.getLeaderboard(query),
      tags: ['leaderboard'],
      staleMs: 60_000,
    }),
    matchHistory: (page: number, pageSize: number): ResourceDescriptor<Page<MatchRecord>> => ({
      key: `history:${page}:${pageSize}`,
      load: () => services.profile.getMatchHistory(page, pageSize),
      tags: ['history'],
    }),
  };
}

export type Resources = ReturnType<typeof resources>;
