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

/**
 * Why this game gave no rewards or did not count at all. `countsForStats` (when the server sends
 * it) decides the chip: a game outside the record "did not count", otherwise it gave "no rewards".
 */
export function notCountedText(reason: RewardBlockedReason, countsForStats?: boolean): NotCountedText {
  const text = REASONS[reason] ?? { label: 'No rewards', detail: 'This game gave no rewards.' };
  if (countsForStats === undefined) return text;
  return { ...text, label: countsForStats ? 'No rewards' : 'Did not count' };
}

const REASONS: Readonly<Record<string, NotCountedText>> = {
  left_early: { label: 'No rewards', detail: 'You left before turn 4: it counts as a normal loss, without gold.' },
  opponent_left_early: { label: 'Did not count', detail: 'Your opponent left before turn 4, so the game counts for nothing on your side.' },
  short_game: { label: 'No rewards', detail: 'Ended before turn 4: the player who left takes a normal loss, the other player gets nothing.' },
  same_opponent_cap: {
    label: 'Did not count',
    detail: 'More than 5 rewarded games against the same player within 24 hours: this one counted for neither player.',
  },
  ai_daily_cap: { label: 'No rewards', detail: 'More than 20 rewarded AI wins within 24 hours: this game gave no gold or progress.' },
};
