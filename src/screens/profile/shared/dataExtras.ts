/**
 * Fields WP-DATA is adding to the data contract (approved by the orchestrator, 2026-12-19). The
 * screens read them through these views so the code works before and after they land; when
 * they are in `src/data/types.ts` the intersections collapse to the real types and the interim
 * derivations below are a one-line swap.
 */
import type { CardBackCollection, CardBackRef, ChallengeBoard, LeaderboardEntry, LeaderboardPage, MatchRecord } from '../../../data';

export type LeaderboardEntryView = LeaderboardEntry & {
  heroId?: number | null;
  cardBackId?: number | null;
};

export type LeaderboardPageView = Omit<LeaderboardPage, 'entries'> & {
  entries: LeaderboardEntryView[];
  /** The signed-in player's own row with the server position (also outside the top 100). */
  me?: LeaderboardEntryView | null;
};

/**
 * Why a game gave no rewards / did not count, as the server names it (per player):
 * `left_early` (left before turn 4: a normal loss, no gold), `opponent_left_early` (the opponent
 * left before turn 4: nothing counts), `same_opponent_cap` (more than 5 rewarded games against
 * the same player in 24 h: counts for neither), `ai_daily_cap` (more than 20 rewarded AI wins in
 * 24 h: no gold or progress); game-level `short_game`. Unknown codes get a generic sentence.
 */
export type RewardBlockedReason = 'short_game' | 'left_early' | 'opponent_left_early' | 'same_opponent_cap' | 'ai_daily_cap' | (string & {});

export type AiDifficulty = 'easy' | 'medium' | 'hard';

/** BACKEND-DESIGN §7.2 extras (all absent on a 1.x database); the opponent's name is `opponentName`. */
export type MatchRecordView = MatchRecord & {
  mode?: 'pvp' | 'ai';
  aiDifficulty?: AiDifficulty | null;
  opponentId?: string | null;
  opponentHeroId?: number | null;
  heroId?: number | null;
  rankBefore?: number | null;
  rankAfter?: number | null;
  rankDelta?: number | null;
  gold?: number | null;
  unlockedCardBacks?: CardBackRef[];
  countsForStats?: boolean;
  countsForRewards?: boolean;
  rewardBlockedReason?: RewardBlockedReason | null;
  excludedReason?: string | null;
};

/** Claims are refused until the 2.0 release lock-down ends; the board says so. */
export type ChallengeBoardView = ChallengeBoard & { canClaim?: boolean };

/** Shown instead of an error for functions that open with the release ("Buying card backs …"). */
export const OPENS_WITH_RELEASE = 'is available with the 2.0 release.';

export type CardBackCollectionView = CardBackCollection & {
  /** The card-back functions of the 2.0 backend are deployed (collection, progress). */
  available?: boolean;
  canBuy?: boolean;
  canEquip?: boolean;
};

export interface CardBackFeatures {
  /** The collection is real (2.0 backend): otherwise show it read-only, "coming with 2.0". */
  available: boolean;
  canBuy: boolean;
  canEquip: boolean;
}

/**
 * Interim: before WP-DATA's flags, a 1.x database answers with the default back only, so "more
 * than one back" means the 2.0 card-back functions answered.
 */
export function cardBackFeatures(collection: CardBackCollectionView | undefined): CardBackFeatures {
  if (!collection) return { available: false, canBuy: false, canEquip: false };
  const available = collection.available ?? collection.backs.length > 1;
  return { available, canBuy: available && (collection.canBuy ?? true), canEquip: available && (collection.canEquip ?? true) };
}

/**
 * Interim: the server's minimum number of games before a win rate is shown (a70 `MIN_GAMES`).
 * The leaderboard page states it (`minGamesForWinRate`); screens without that page use this.
 */
export const WIN_RATE_MIN_GAMES_FALLBACK = 10;
