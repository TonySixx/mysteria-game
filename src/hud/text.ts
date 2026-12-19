/**
 * Every player-facing string of the match HUD (English, plain text — never HTML). Server strings
 * (chat, notices, rejections) are shown as they arrive and are never parsed as markup.
 */
import type { EmoteId } from '../domain/intents';
import type { GameResult } from '../domain/snapshot';
import type { Side } from '../domain/types';
import type { FinalBlow } from '../match/cues';
import type { BlockReason } from '../match/interaction/machine';

export type Outcome = 'victory' | 'defeat' | 'draw';

export function outcomeOf(result: GameResult): Outcome {
  if (result.winner === 'draw') return 'draw';
  return result.winner === 'self' ? 'victory' : 'defeat';
}

export const OUTCOME_TITLE: Readonly<Record<Outcome, string>> = {
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
};

export interface Names {
  self: string;
  opponent: string;
}

/** What dealt the last blow, in words ("Fireball dealt 6 damage"). Null when unknown. */
export function finalBlowText(blow: FinalBlow | null, names: Names): string | null {
  if (!blow) return null;
  if (blow.cause === 'fatigue') return blow.target === 'self' ? 'Your deck ran dry: fatigue dealt the final blow.' : `${names.opponent}'s deck ran dry: fatigue dealt the final blow.`;
  const amount = blow.amount > 0 ? ` dealing ${blow.amount} damage` : '';
  if (blow.card) return `Final blow: ${blow.card.name}${amount}.`;
  if (blow.abilityName) return `Final blow: hero power ${blow.abilityName}${amount}.`;
  if (blow.source?.kind === 'hero') return `Final blow: ${blow.source.side === 'self' ? 'your hero' : `${names.opponent}'s hero`}${amount}.`;
  return null;
}

/** One line under the result banner: why the game ended. */
export function resultReasonText(result: GameResult, names: Names): string {
  const outcome = outcomeOf(result);
  switch (result.reason) {
    case 'heroDefeated':
      return outcome === 'victory' ? `${names.opponent}'s hero has fallen.` : outcome === 'defeat' ? 'Your hero has fallen.' : 'Both heroes fell at the same time.';
    case 'surrender': {
      const by: Side | null = result.surrenderedBy ?? (outcome === 'victory' ? 'opponent' : outcome === 'defeat' ? 'self' : null);
      if (by === 'self') return 'You surrendered.';
      if (by === 'opponent') return `${names.opponent} surrendered.`;
      return 'The game ended by surrender.';
    }
    case 'disconnect':
      return outcome === 'victory' ? `${names.opponent} left and did not come back in time.` : 'You were disconnected for too long.';
    case 'draw':
      return 'Both heroes fell at the same time.';
    default:
      return 'The game has ended.';
  }
}

/** Why the rewards did not count (server `blockedReason`), or a generic line. */
export function notCountedText(reason: string | null | undefined): string {
  switch (reason) {
    case 'shortGame':
      return 'The game ended before turn 4, so it does not count for rewards.';
    case 'sameOpponentCap':
      return 'You have played this opponent 5 times today. More games against them count again tomorrow.';
    case 'aiDailyCap':
    case 'aiWinCap':
    case 'aiDailyWinCap':
      return 'You reached today\u2019s limit of 20 rewarded wins against the AI. AI games count again tomorrow.';
    default:
      return 'This game does not count for rewards.';
  }
}

export const REWARDS_TEXT = {
  waiting: 'Counting your rewards\u2026',
  slow: 'Your rewards will appear in your profile shortly.',
  notRecorded: 'The result will be recorded shortly.',
  delayed: 'Your result has now been recorded.',
  claimInChallenges: 'Claim your reward in Challenges.',
} as const;

export const EMOTE_LABELS: Readonly<Record<EmoteId, string>> = {
  greetings: 'Greetings!',
  wellPlayed: 'Well played!',
  thanks: 'Thanks!',
  wow: 'Wow!',
  oops: 'Oops!',
  threaten: 'You will regret that!',
};

export const EMOTE_ORDER: readonly EmoteId[] = ['greetings', 'wellPlayed', 'thanks', 'wow', 'oops', 'threaten'];

/** Intro line of each hero (PARITY §2.16), by `hero.image`. */
export const HERO_INTRO_LINES: Readonly<Record<string, string>> = {
  mage: 'Time to make things disappear... permanently!',
  priest: 'Let\u2019s heal... your defeat!',
  seer: 'I already saw you lose!',
  defender: 'Stand behind me... or else!',
  warrior: 'Strength needs no strategy!',
  frostmage: 'Ice to meet you!',
};

/** Client-side refusals (the interaction machine), in the words of the old client where it had them. */
export const BLOCK_TEXT: Readonly<Partial<Record<BlockReason, string>>> = {
  notYourTurn: 'Not your turn!',
  notEnoughMana: 'Not enough mana!',
  boardFull: 'Your board is full!',
  cannotAttack: 'This unit cannot attack!',
  alreadyUsed: 'Hero power already used this turn!',
  noValidTarget: 'No valid target!',
  invalidTarget: 'That is not a valid target.',
  unplayable: 'You cannot play that now.',
};

export const CONNECTION_TEXT = {
  failed: 'Could not get back into the game.',
  failedHint: 'The connection did not come back in time.',
  rejoining: 'Rejoining your game\u2026',
  opponentDisconnected: (name: string) => `${name} disconnected.`,
  opponentWaiting: 'Waiting for them to come back',
  opponentReconnected: (name: string) => `${name} is back.`,
} as const;

export const SURRENDER_TEXT = {
  title: 'Surrender?',
  message: 'You lose this game. It counts like any other loss.',
  confirm: 'Surrender',
  cancel: 'Keep playing',
  pending: 'Surrendering\u2026',
} as const;

/** "AI · Hard" for the opponent plate. */
export function aiLabel(difficulty: string | null | undefined): string {
  if (!difficulty) return 'AI';
  const map: Record<string, string> = { easy: 'Easy', normal: 'Medium', medium: 'Medium', hard: 'Hard' };
  return `AI \u00b7 ${map[difficulty] ?? difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}`;
}
