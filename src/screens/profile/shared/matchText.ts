/**
 * Plain-language texts for match results (history rows): end reasons and why a game did not
 * count. The rules are the server's (BACKEND-DESIGN §9, a60); the client only explains them.
 */
import type { MatchEndReason, MatchResult } from '../../../data';
import type { RewardBlockedReason } from './dataExtras';

export const RESULT_LABELS: Readonly<Record<MatchResult, string>> = { win: 'Victory', loss: 'Defeat', draw: 'Draw' };

/** How the game ended, from the player's point of view; `null` for a normal ending. */
export function endReasonText(reason: MatchEndReason | null | undefined, result: MatchResult): string | null {
  if (reason === 'surrender') return result === 'win' ? 'Opponent surrendered' : 'You surrendered';
  if (reason === 'disconnect') return result === 'win' ? 'Opponent disconnected' : 'You disconnected';
  if (reason === 'heroDefeated' && result === 'draw') return 'Both heroes fell';
  return null;
}

export interface NotCountedText {
  /** Short chip label. */
  label: string;
  /** One sentence for the row. */
  detail: string;
}

/** Why this game gave no rewards (and, for the cap, did not count at all). */
export function notCountedText(reason: RewardBlockedReason): NotCountedText {
  switch (reason) {
    case 'left_early':
      return { label: 'No rewards', detail: 'You left early by surrender or disconnect: it counts as a normal loss, without rewards.' };
    case 'opponent_left_early':
      return { label: 'No rewards', detail: 'Your opponent left early by surrender or disconnect, so this game gave you nothing.' };
    case 'short_game':
      return { label: 'No rewards', detail: 'Ended early by a surrender or disconnect: the player who left takes a normal loss, the other player gets nothing.' };
    case 'same_opponent_cap':
      return { label: 'Did not count', detail: 'You reached the daily limit of counted games against this opponent, so this game counted for neither player.' };
    case 'ai_daily_cap':
      return { label: 'No rewards', detail: 'You reached the daily limit of rewarded AI wins: AI games give no gold or progress until it resets.' };
    default:
      return { label: 'No rewards', detail: 'This game gave no rewards.' };
  }
}
