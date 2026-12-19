/**
 * Every player-facing string of the match HUD (English, plain text — never HTML). Server strings
 * (chat, notices, rejections) are shown as they arrive and are never parsed as markup.
 */
import type { EmoteId } from '../domain/intents';
import type { GameResult, TargetClass } from '../domain/snapshot';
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
export function notCountedText(reason: string | null | undefined, aiGame = false): string {
  switch (reason) {
    case 'leftEarly':
      return aiGame ? 'You left before turn 4, so the game pays no rewards.' : 'You left before turn 4: it counts as a loss and pays no rewards.';
    case 'opponentLeftEarly':
      return 'Your opponent left before turn 4, so the game does not count: no win, no rank change, no rewards.';
    case 'sameOpponentCap':
      return 'You have played this opponent 5 times today. More games against them count again tomorrow.';
    case 'aiDailyCap':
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
  pending: 'Wait a moment \u2014 your last move is still on its way.',
  gameOver: 'The game is over.',
  unavailable: 'Your hero power cannot be used now.',
};

/**
 * A connection text the HUD reacts to, not only shows (pinned to src/net by a test): the game is gone,
 * so the scrim says so instead of a failed connection. (A move caught by a dropped link comes as a
 * `connection` notice with reason `unconfirmed`: no text match needed.)
 */
export const NET_TEXT = {
  gameGone: 'The game ended while you were away.',
} as const;

export const CONNECTION_TEXT = {
  failed: 'Could not get back into the game.',
  failedHint: 'The connection did not come back in time.',
  gameGone: 'The game ended while you were away.',
  gameGoneHint: 'You can start a new one from the menu.',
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

export const TURN_TEXT = {
  self: 'Your turn',
  opponent: (name: string) => `${name || 'Opponent'}\u2019s turn`,
  first: (side: Side, opponent: string) => (side === 'self' ? 'You go first' : `${opponent || 'Your opponent'} goes first`),
} as const;

/** A countered spell, said at the caster (PARITY 69). */
export const COUNTERED_TEXT: Readonly<Record<Side, string>> = {
  self: 'Your spell was countered!',
  opponent: 'Their spell was countered!',
};

const TARGET_CLASS_TEXT: Readonly<Record<TargetClass, string>> = {
  enemyMinion: 'Choose an enemy minion',
  enemyCharacter: 'Choose an enemy',
  friendlyMinion: 'Choose one of your minions',
  friendlyCharacter: 'Choose a friendly character',
};

/** The aiming line: what to pick (server `targetClass`) and whether it may be left out. */
export function targetPromptText(what: 'card' | 'heroPower' | 'attack', targetClass: TargetClass | null, required: boolean): string {
  if (what === 'attack') return 'Choose what to attack';
  const pick = targetClass ? TARGET_CLASS_TEXT[targetClass] : 'Choose a target';
  const subject = what === 'heroPower' ? `${pick} for your hero power` : pick;
  return required ? subject : `${subject}, or play without a target`;
}

export const LOG_TEXT = {
  title: 'Log',
  empty: 'Nothing has happened yet.',
} as const;

export const CHAT_TEXT = {
  title: 'Chat',
  placeholder: 'Say something\u2026',
  send: 'Send',
  empty: 'No messages yet.',
  mutedEmpty: 'Your opponent is muted.',
  closed: 'The game is over.',
  mute: 'Mute opponent',
  tooFast: 'You are sending messages too fast. Wait a moment.',
} as const;

export const DRAWER_TEXT = {
  title: 'Log and chat',
  open: 'Open log and chat',
  openUnread: (n: number) => `Open log and chat (${n} new ${n === 1 ? 'message' : 'messages'})`,
  close: 'Close log and chat',
} as const;

export const EMOTE_TEXT = {
  title: 'Emotes',
  open: 'Emotes',
  tooFast: 'Slow down a little.',
} as const;

/** Why a chat line or emote was refused (server code), in plain words. */
export function socialRefusalText(code: string, message: string | null | undefined): string {
  if (code === 'RATE_LIMITED') return 'Slow down a little.';
  if (code === 'GAME_OVER') return 'The game is over.';
  return message || 'That could not be sent.';
}

/** Hero class by hero image key. */
export const HERO_CLASS: Readonly<Record<string, string>> = {
  mage: 'Fire Mage',
  priest: 'Priest',
  seer: 'Seer',
  defender: 'Defender',
  warrior: 'Warrior',
  frostmage: 'Frost Mage',
};

export const INSPECT_TEXT = {
  hero: 'Hero',
  heroPower: 'Hero power',
  used: 'Used this turn',
  secret: 'Secret',
  secretOwner: 'Opponent\u2019s secret',
  secretHidden: 'Hidden until it is triggered.',
  health: (health: number, max: number) => `${health} / ${max} health`,
  mana: (cost: number) => `${cost} mana`,
  cardType: { unit: 'Unit', spell: 'Spell', secret: 'Secret' } as Record<string, string>,
  stats: (attack: number, health: number) => `${attack} attack \u00b7 ${health} health`,
  taunt: 'Taunt',
  divineShield: 'Divine Shield',
  frozen: 'Frozen',
  sleeping: 'Can\u2019t attack this turn',
  cursed: 'Takes double damage',
  blind: '50% chance to miss',
  attackTwice: 'Attacks twice',
  cannotAttack: 'Never attacks',
  returnsIn: (n: number) => `Returns in ${n} ${n === 1 ? 'turn' : 'turns'}`,
} as const;

/** A player's name as the HUD shows it: the AI's " (AI)" suffix goes (its plate and cards say AI already). */
export function plainName(name: string, aiGame: boolean | null | undefined): string {
  return aiGame ? name.replace(/\s*\(AI\)\s*$/i, '') : name;
}
