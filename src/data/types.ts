/**
 * Data shapes of the meta game (menus, profile, collection, decks, store, challenges,
 * leaderboard, cosmetics) as the 2.0 UI uses them: camelCase, no database column names.
 * Supabase row shapes stay inside `src/data/supabase/`. Contract: mysteria-server
 * `docs/BACKEND-DESIGN.md` §7.
 */
import type { CardType, Rarity } from '../domain/types';

export interface CardDef {
  id: number;
  name: string;
  type: CardType;
  rarity: Rarity | null;
  manaCost: number;
  attack: number | null;
  health: number | null;
  effect: string;
  /** Art key (camelCase), resolved by src/lib/cardAssets. */
  image: string;
}

export interface HeroDef {
  id: number;
  name: string;
  image: string;
  /** Not stored per hero today; every hero starts with 30. */
  health: number;
  abilityName: string;
  abilityDescription: string;
  abilityCost: number;
}

export interface Profile {
  id: string;
  username: string;
  rank: number;
  wins: number;
  losses: number;
  /** 0 until the draw column exists (BACKEND-DESIGN a10). */
  draws: number;
  totalGames: number;
  heroId: number | null;
  /** Equipped card back; the default back (1, `sanctum-seal`) until the card-back tables exist. */
  cardBackId: number;
  createdAt: string | null;
}

/** Server-side record of the Terms acceptance (`<legal>` of BACKEND-DESIGN §7.2). */
export interface LegalAcceptanceStatus {
  accepted: boolean;
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedAt: string | null;
  currentTermsVersion: string;
  currentPrivacyVersion: string;
  needsAcceptance: boolean;
}

/** Everything the menu needs right after sign-in (`ensure_my_profile`). */
export interface Account {
  profile: Profile;
  gold: number;
  /** `null` while the server has no acceptance table (TRANSITIONAL); use the session's metadata then. */
  legal: LegalAcceptanceStatus | null;
  /** The profile was created by this call (failed sign-up repaired, or first 2.0 sign-in). */
  created: boolean;
  /** The requested username was taken or broke the rules and was changed by the server. */
  usernameAdjusted: boolean;
}

export interface OwnedCard {
  card: CardDef;
  quantity: number;
}

export interface DeckCard {
  cardId: number;
  quantity: number;
}

export interface Deck {
  id: string;
  name: string;
  isActive: boolean;
  cards: DeckCard[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DeckSaveInput {
  /** `null` creates a deck. */
  id: string | null;
  name: string;
  cards: DeckCard[];
  /** Make it the active deck (a new deck also becomes active when the player has none). */
  makeActive?: boolean;
}

export interface DeckSaveResult {
  /**
   * The saved deck's id. Screens must continue with THIS id (review L5): before the 2.0
   * backend an edit is saved as a new deck and the old one removed, so the id changes.
   */
  deckId: string;
  isActive: boolean;
}

export interface DeckDeleteResult {
  deletedId: string;
  /** The active deck afterwards (the server picks one, or creates a Starter Deck). */
  activeDeckId: string | null;
}

/**
 * Rarity odds of a pack as the database stores them (`card_packs.rarity_distribution`):
 * relative weights that apply to the non-guaranteed cards, plus their sum, so the store can
 * show "weight / total" without typing odds into the client (ToS §5, LEGAL-NOTES G19).
 */
export interface PackOdds {
  weights: Partial<Record<Rarity, number>>;
  total: number;
}

/** `odds`, `cardCount` and `guaranteed` are always set by the data layer; optional only for hand-made fakes. */
export interface CardPack {
  id: number;
  name: string;
  /** Shown in the store; states the guaranteed rarity (ToS §5, LEGAL-NOTES G19). */
  description: string;
  price: number;
  /** Pack art id as stored (`'basic_pack'` / `'premium_pack'`); the store picks the 3D variant by it. */
  image: string;
  /** `null` when the database has no readable distribution. */
  odds?: PackOdds | null;
  /** Cards per pack (`card_packs.card_count` when present, else 3). */
  cardCount?: number;
  /** Rarity of the guaranteed card (`card_packs.guaranteed_rarity` when present), else `null` — then the description states it. */
  guaranteed?: Rarity | null;
}

/** A card from a pack. */
export interface PackCard extends CardDef {
  /** The player did not own this card before the purchase. */
  isNew: boolean;
  /** Copies owned after the purchase. */
  owned: number;
}

export interface CardBackRef {
  id: number;
  slug: string;
  name: string;
  rarity: CardBackRarity;
}

export interface PackPurchase {
  packId: number;
  cards: PackCard[];
  /** Gold after the purchase; `null` if it could not be read (the gold resource is refreshed anyway). */
  goldBalance: number | null;
  /** An epic card back that dropped from this pack. */
  cardBack: CardBackRef | null;
}

export type ChallengeResetPeriod = 'daily' | 'weekly';

export interface Challenge {
  id: number;
  name: string;
  description: string;
  rewardGold: number;
  conditionType: string;
  conditionValue: number;
  /** `null` = unlimited (can be accepted again after claiming). */
  resetPeriod: ChallengeResetPeriod | null;
}

export interface PlayerChallenge {
  challenge: Challenge;
  progress: number;
  completed: boolean;
  rewardClaimed: boolean;
  lastReset: string | null;
  /** When daily/weekly progress resets (ISO); `null` for unlimited challenges. */
  resetsAt: string | null;
}

export interface ChallengeBoard {
  /** Accepted challenges, sorted unlimited → daily → weekly. */
  active: PlayerChallenge[];
  /** Not accepted yet, same order. */
  available: Challenge[];
  /**
   * Claiming rewards works. Always `true`: the 1.x payout runs until the release lock-down and
   * `claim_challenge` from then on (the switch is automatic). Optional only for hand-made fakes.
   */
  canClaim?: boolean;
}

export interface ChallengeClaim {
  challengeId: number;
  gold: number;
  goldBalance: number | null;
  unlockedCardBacks: CardBackRef[];
}

export type LeaderboardSort = 'rank' | 'wins' | 'losses' | 'totalGames' | 'winRate' | 'username';

export interface LeaderboardQuery {
  sort: LeaderboardSort;
  direction?: 'asc' | 'desc';
}

export interface LeaderboardEntry {
  /** 1-based place: the server's position for rank, wins and win rate (also when sorted ascending). */
  position: number;
  username: string;
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  /** Wins per game, 0–1 (4 decimals); `null` below `minGamesForWinRate` games. */
  winRate: number | null;
  /** The player's hero (portrait). Always set by the data layer; optional for hand-made fakes. */
  heroId?: number | null;
  /** The player's equipped card back; `null` before migration a30. Optional like `heroId`. */
  cardBackId?: number | null;
  /** The signed-in player. */
  isMe: boolean;
}

export interface LeaderboardPage {
  entries: LeaderboardEntry[];
  /**
   * The signed-in player's own row with the server's position for this sort (also when not in
   * the top 100). `null` when signed out, not listed (win rate below the minimum games), or
   * before the 2.0 leaderboard view. Always set by the data layer; optional for hand-made fakes.
   */
  me?: LeaderboardEntry | null;
  /** "Total Players: N". */
  totalPlayers: number;
  /** Win-rate sorting lists only players with at least this many games. */
  minGamesForWinRate: number;
}

export type MatchResult = 'win' | 'loss' | 'draw';
export type MatchEndReason = 'heroDefeated' | 'surrender' | 'disconnect';

export interface MatchRecord {
  id: string;
  createdAt: string;
  /** `null` for a deleted account. */
  opponentName: string | null;
  result: MatchResult;
  /** Same as `result === 'win'`. */
  won: boolean;
  durationSeconds: number | null;
  /** `null` for 1.x records. */
  endReason: MatchEndReason | null;
  turns: number | null;
  // 2.0 extras from `get_my_match_history` (BACKEND-DESIGN §7.2); absent on 1.x records.
  // `id` = gameId, `createdAt` = playedAt, `opponentName` = opponentUsername.
  mode?: 'pvp' | 'ai';
  /** AI games only. */
  aiDifficulty?: 'easy' | 'medium' | 'hard' | null;
  /** `null` in AI games. */
  opponentId?: string | null;
  opponentHeroId?: number | null;
  /** The player's own hero in that game. */
  heroId?: number | null;
  rankBefore?: number | null;
  rankAfter?: number | null;
  rankDelta?: number | null;
  gold?: number | null;
  countsForStats?: boolean;
  countsForRewards?: boolean;
  /** This player: `left_early` | `opponent_left_early` | `same_opponent_cap` | `ai_daily_cap` (unknown codes passed through). */
  rewardBlockedReason?: string | null;
  /** The game: `short_game` | `same_opponent_cap` | `ai_daily_cap` (unknown codes passed through). */
  excludedReason?: string | null;
  unlockedCardBacks?: CardBackRef[];
}

export interface Page<T> {
  items: T[];
  total: number;
  hasMore: boolean;
}

export type CardBackRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type CardBackUnlock = 'default' | 'gold' | 'challenge' | 'pack_drop' | 'milestone';
export type CardBackSource = 'default' | 'purchase' | 'challenge' | 'pack_drop' | 'milestone' | 'grant';

export interface CardBack extends CardBackRef {
  unlockType: CardBackUnlock;
  /** Only for `gold` backs. */
  priceGold: number | null;
  /** How to get it (server text). */
  description: string;
  owned: boolean;
  unlockedAt: string | null;
  source: CardBackSource | null;
  /** Counter towards a challenge / milestone unlock. */
  progress: { current: number; target: number } | null;
}

export interface CardBackCollection {
  equippedId: number;
  /** All active backs in catalogue order, owned or not. */
  backs: CardBack[];
  /**
   * The card-back catalogue exists (migration a30); `false` = only the default back is shown.
   * The three flags are always set by the data layer; optional only so hand-made fakes compile.
   */
  available?: boolean;
  /** Buying is open (`buy_card_back` callable — from the lock-down on). */
  canBuy?: boolean;
  /** Equipping is open (`equip_card_back` callable — from the lock-down on). */
  canEquip?: boolean;
}

export interface CardBackPurchase {
  cardBack: CardBackRef;
  goldBalance: number | null;
}

/** Codes of BACKEND-DESIGN `username_problem` / `check_username`. */
export type UsernameProblem = 'required' | 'too_short' | 'too_long' | 'invalid_characters' | 'reserved' | 'taken' | 'rename_too_soon';

export interface UsernameCheck {
  username: string;
  available: boolean;
  problem: UsernameProblem | null;
}

/** Registration consent record (registration-consent.md §5). Same shape as `LegalConsentRecord` in `src/legal`. */
export interface LegalConsent {
  termsVersion: string;
  privacyVersion: string;
  ageConfirmed: true;
}

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  consent: LegalConsent;
}

export interface SignUpResult {
  /** `null` when the project requires e-mail confirmation: tell the player to check their inbox. */
  session: Session | null;
  /** The username the account got (the server may adjust a taken or invalid one). */
  username: string;
  usernameAdjusted: boolean;
}

export interface Session {
  userId: string;
  email: string | null;
  /** From sign-up metadata; the profile's username is authoritative. */
  username: string | null;
  /** Bearer token for the game server (`net/session`). */
  accessToken: string;
  /** Epoch seconds. */
  expiresAt: number | null;
  /** `user_metadata.legal.terms_version` — compared with TERMS_VERSION by the login prompt. */
  acceptedTermsVersion: string | null;
  privacyVersionSeen: string | null;
}

/**
 * `passwordRecovery`: the player opened the link of a password-reset e-mail. The session may
 * only be used to set a new password (`updatePassword`); the shell sends the player to that
 * step and treats them as signed in only afterwards (`userUpdated`).
 */
export type SessionEvent = 'initial' | 'signedIn' | 'signedOut' | 'tokenRefreshed' | 'userUpdated' | 'passwordRecovery';

/** Result of `acceptLegal`. */
/**
 * The refreshed session (carrying the new `acceptedTermsVersion`; `null` if neither a refresh nor
 * the stored session is available) plus, with the 2.0 backend, the server's record after the
 * acceptance (review I5). `legal` is absent or `null` before 2.0.
 */
export type LegalAcceptResult = (Session & { legal?: LegalAcceptanceStatus | null }) | null;

/**
 * What the backend offers right now (capability checks), so screens can disable a button up
 * front instead of failing (review L6).
 */
export interface Features {
  /** Always true: the 1.x purchase until the lock-down, `buy_pack` afterwards. */
  buyPacks: boolean;
  /** Always true: the 1.x payout until the lock-down, `claim_challenge` afterwards. */
  claimChallenges: boolean;
  /** `buy_card_back` is callable (from the lock-down on). */
  buyCardBacks: boolean;
  /** `equip_card_back` is callable (from the lock-down on). Equipping the default back always works. */
  equipCardBacks: boolean;
  /** `set_username` exists (migration a40). */
  changeUsername: boolean;
}

/** Where the legal acceptance is recorded: on the server (2.0), only in metadata (1.x), or not known yet. */
export type LegalRecordSource = 'server' | 'metadata' | 'unknown';
