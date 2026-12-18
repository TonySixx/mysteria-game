/**
 * Service boundary of the meta game. Screens depend on these interfaces only; implementations
 * live in `src/data/supabase/` today and may move behind server endpoints per service.
 *
 * Security model (remake-design/SECURITY-AUDIT.md §4): clients READ; every valuable write is an
 * RPC that takes the user from `auth.uid()` — so no method here takes a user id for writes,
 * and reads of "my" data use the session user. Transitional implementations that still use
 * the 1.x write paths are marked TRANSITIONAL and switch to the §4.4 RPCs in Phase 2–3.
 */
import type { Unsubscribe } from '../core/emitter';
import type {
  CardBack,
  CardDef,
  CardPack,
  Deck,
  DeckCard,
  HeroDef,
  LeaderboardEntry,
  LegalConsent,
  MatchRecord,
  OwnedCard,
  Page,
  PlayerChallenge,
  Challenge,
  Profile,
  Session,
} from './types';

export interface AuthService {
  getSession(): Promise<Session | null>;
  onSessionChange(listener: (session: Session | null) => void): Unsubscribe;
  signIn(email: string, password: string): Promise<Session>;
  /** Creates the account with the consent record in user metadata (one request). */
  signUp(input: { email: string; password: string; username: string; consent: LegalConsent }): Promise<Session | null>;
  /** Existing accounts / changed terms: records acceptance and refreshes the token. */
  acceptLegal(consent: LegalConsent): Promise<void>;
  markPrivacySeen(version: string): Promise<void>;
  signOut(): Promise<void>;
}

export interface ProfileService {
  getMyProfile(): Promise<Profile>;
  getMatchHistory(page: number, pageSize: number): Promise<Page<MatchRecord>>;
  /** §4.4 `set_hero` (TRANSITIONAL: column update `hero_id`). */
  setHero(heroId: number): Promise<void>;
}

export interface CatalogService {
  getCards(): Promise<CardDef[]>;
  getHeroes(): Promise<HeroDef[]>;
  getPacks(): Promise<CardPack[]>;
  getChallenges(): Promise<Challenge[]>;
}

export interface CollectionService {
  getMyCards(): Promise<OwnedCard[]>;
  getMyGold(): Promise<number>;
}

export interface DeckService {
  getMyDecks(): Promise<Deck[]>;
  /** §4.4 `save_deck` (validated server side). TRANSITIONAL: table writes. Returns the deck id. */
  saveDeck(input: { id: string | null; name: string; cards: DeckCard[] }): Promise<string>;
  deleteDeck(id: string): Promise<void>;
  setActiveDeck(id: string): Promise<void>;
}

export interface StoreService {
  /** §4.4 `buy_pack`. Returns the cards rolled. TRANSITIONAL: `purchase_card_pack`. */
  buyPack(packId: number): Promise<CardDef[]>;
}

export interface ChallengeService {
  getMyChallenges(): Promise<PlayerChallenge[]>;
  accept(challengeId: number): Promise<void>;
  /** §4.4 `claim_challenge`; returns gold awarded. */
  claim(challengeId: number): Promise<number>;
}

export interface LeaderboardService {
  getTop(sort: 'rank' | 'wins' | 'winRate'): Promise<LeaderboardEntry[]>;
}

/** Card backs (SECURITY-AUDIT §4.7). Not backed by the database until Phase 2. */
export interface CosmeticsService {
  getCardBacks(): Promise<CardBack[]>;
  getMyCardBacks(): Promise<number[]>;
  equipCardBack(id: number): Promise<void>;
  buyCardBack(id: number): Promise<void>;
}

export interface Services {
  auth: AuthService;
  profile: ProfileService;
  catalog: CatalogService;
  collection: CollectionService;
  decks: DeckService;
  store: StoreService;
  challenges: ChallengeService;
  leaderboard: LeaderboardService;
  cosmetics: CosmeticsService;
}
