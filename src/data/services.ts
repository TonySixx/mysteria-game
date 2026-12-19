/**
 * Service boundary of the meta game. Screens depend on these interfaces only (`getServices()`);
 * implementations live in `src/data/supabase/` today.
 *
 * Security model (remake-design/SECURITY-AUDIT.md §4, mysteria-server docs/BACKEND-DESIGN.md §7):
 * clients READ; every valuable write is an RPC that takes the player from `auth.uid()`, so no
 * method here takes a user id. Each write uses its 2.0 RPC when the database has it and falls
 * back to the 1.x path (marked TRANSITIONAL in the implementation) until then.
 *
 * Errors: every method rejects with a `DataError` (`src/data/errors.ts`) whose `message` can be
 * shown to the player as is.
 */
import type { Unsubscribe } from '../core/emitter';
import type {
  Account,
  CardBackCollection,
  CardBackPurchase,
  CardDef,
  CardPack,
  Challenge,
  ChallengeBoard,
  ChallengeClaim,
  Deck,
  DeckDeleteResult,
  DeckSaveInput,
  DeckSaveResult,
  HeroDef,
  LeaderboardPage,
  LeaderboardQuery,
  Features,
  LegalAcceptResult,
  LegalConsent,
  LegalRecordSource,
  MatchRecord,
  OwnedCard,
  PackPurchase,
  Page,
  PlayerChallenge,
  Profile,
  Session,
  SessionEvent,
  SignUpInput,
  SignUpResult,
  UsernameCheck,
} from './types';

export interface AuthService {
  /** The stored session (refreshed by supabase-js when expired), or `null` when signed out. */
  getSession(): Promise<Session | null>;
  /** Fires once with the restored session (`initial`), then on every change (incl. token refresh). */
  onSessionChange(listener: (session: Session | null, event: SessionEvent) => void): Unsubscribe;
  /** Signs in and makes sure the account is complete (profile, gold, starter deck). */
  signIn(email: string, password: string): Promise<Session>;
  /** Creates the account with the consent record in user metadata (one request), then completes it. */
  signUp(input: SignUpInput): Promise<SignUpResult>;
  /** Rules + availability (ignoring case) for the registration form. Works signed out. */
  checkUsername(username: string): Promise<UsernameCheck>;
  /** Login prompt: records the acceptance on the server and in metadata, then refreshes the token. */
  acceptLegal(consent: LegalConsent): Promise<LegalAcceptResult>;
  /**
   * Sends a password-reset e-mail whose link opens `/reset-password` (a `passwordRecovery`
   * session). Resolves the same way whether or not an account uses the address.
   */
  requestPasswordReset?(email: string): Promise<void>;
  /** Sets a new password — in a `passwordRecovery` session, or when signed in. */
  updatePassword?(newPassword: string): Promise<void>;
  /** Privacy Policy changed: remember the version the player has seen. */
  markPrivacySeen(version: string): Promise<void>;
  /** New access token now (e.g. the game server said the token expired). */
  refreshSession(): Promise<Session | null>;
  /** Signs out on this device. */
  signOut(): Promise<void>;
}

export interface ProfileService {
  /** Profile + gold + legal status; creates a missing profile (`ensure_my_profile`). Call after sign-in. */
  getMyAccount(): Promise<Account>;
  getMyProfile(): Promise<Profile>;
  /** PvP history, newest first. `page` is 0-based. */
  getMatchHistory(page: number, pageSize: number): Promise<Page<MatchRecord>>;
  setHero(heroId: number): Promise<void>;
  /** One rename per 30 days. Returns the new username. Needs the 2.0 backend. */
  setUsername(username: string): Promise<string>;
}

export interface CatalogService {
  /** All collectible cards, by mana cost then name. */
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
  /** Active deck first, then most recently changed. */
  getMyDecks(): Promise<Deck[]>;
  /**
   * Checked with the server's rules first (`validateDeck`); rejects with `validation` +
   * `details.issues`. Continue with `result.deckId` — it differs from `input.id` before the
   * 2.0 backend (an edit is saved as a new deck).
   */
  saveDeck(input: DeckSaveInput): Promise<DeckSaveResult>;
  deleteDeck(id: string): Promise<DeckDeleteResult>;
  setActiveDeck(id: string): Promise<void>;
}

export interface StoreService {
  /** Pays and opens a pack. `insufficientGold` carries `details.missing` when known. */
  buyPack(packId: number): Promise<PackPurchase>;
}

export interface ChallengeService {
  getMyChallenges(): Promise<PlayerChallenge[]>;
  /** Active + available challenges in display order. */
  getBoard(): Promise<ChallengeBoard>;
  accept(challengeId: number): Promise<void>;
  /** Pays a completed challenge once. */
  claim(challengeId: number): Promise<ChallengeClaim>;
}

export interface LeaderboardService {
  /** Top 100 by the chosen column plus the total number of players. */
  getLeaderboard(query: LeaderboardQuery): Promise<LeaderboardPage>;
}

/** Card backs (BACKEND-DESIGN §5). Only the default back exists until migration a30. */
export interface CosmeticsService {
  getMyCardBacks(): Promise<CardBackCollection>;
  equipCardBack(id: number): Promise<void>;
  buyCardBack(id: number): Promise<CardBackPurchase>;
}

/** What the backend offers now (review L6, M2). */
export interface FeatureService {
  /** Probes (harmless calls) what is not known yet. Signed in only. */
  getFeatures(): Promise<Features>;
  /** Where the legal acceptance lives, as far as known (`unknown` until the account was loaded once). */
  legalRecord(): LegalRecordSource;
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
  /**
   * Always present in the real services. `requestPasswordReset`, `updatePassword` and `features`
   * are optional only until every hand-made fake implements them (coordinator, 2026-12-19).
   */
  features?: FeatureService;
}
