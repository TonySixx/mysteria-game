/**
 * WP-MENUS-B's own vocabulary on top of the data contract: reason codes as the screens explain
 * them, the release text, the card-back flags in one place and the win-rate minimum where no
 * leaderboard page is at hand.
 */
import type { CardBackCollection } from '../../../data';

/**
 * Why a game gave no rewards / did not count (`MatchRecord.rewardBlockedReason`, per player):
 * `left_early` (left before turn 4: a normal loss, no gold), `opponent_left_early` (the opponent
 * left before turn 4: nothing counts), `same_opponent_cap` (more than 5 rewarded games against
 * the same player in 24 h: counts for neither), `ai_daily_cap` (more than 20 rewarded AI wins in
 * 24 h: no gold or progress); game-level `short_game`. Unknown codes get a generic sentence.
 */
export type RewardBlockedReason = 'short_game' | 'left_early' | 'opponent_left_early' | 'same_opponent_cap' | 'ai_daily_cap' | (string & {});

/** Shown instead of an error for functions that open with the release ("Buying card backs …"). */
export const OPENS_WITH_RELEASE = 'is available with the 2.0 release.';

export interface CardBackFeatures {
  /** The card-back catalogue exists (2.0 backend): otherwise the screen is a read-only preview. */
  available: boolean;
  canBuy: boolean;
  canEquip: boolean;
}

/** The data layer's card-back flags (`CardBackCollection.available/canBuy/canEquip`). */
export function cardBackFeatures(collection: CardBackCollection | undefined): CardBackFeatures {
  const available = collection?.available === true;
  return { available, canBuy: available && collection?.canBuy === true, canEquip: available && collection?.canEquip === true };
}

/**
 * The server's minimum number of games before a win rate is shown (a70 `MIN_GAMES`). The
 * leaderboard page states it (`minGamesForWinRate`); screens without that page use this.
 */
export const WIN_RATE_MIN_GAMES_FALLBACK = 10;
