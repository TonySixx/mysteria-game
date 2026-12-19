import type { RejectionCode } from '../domain/intents';
import type { MatchMessage } from './GameConnection';

/**
 * Why the server (or the connection on its behalf) refused a player intent. Domain-level: the
 * HUD picks icons/sounds by `code` and shows `message` as plain text (English, PARITY 76).
 * `src/net/protocol/serverText.ts` maps the server's texts onto these codes; the mock
 * connection produces the same codes and messages so the HUD can be built without a server.
 */
export type RejectionReason =
  | 'notYourTurn'
  | 'notEnoughMana'
  | 'boardFull'
  | 'heroPowerUsed'
  | 'alreadyAttacked'
  /** The unit cannot attack now (just summoned, never attacks, no attacks left). */
  | 'cannotAttack'
  | 'frozen'
  | 'mustAttackTaunt'
  | 'noValidTarget'
  | 'invalidTarget'
  | 'targetRequired'
  | 'secretActive'
  | 'unplayable'
  /** The card or unit the intent named is no longer there (state moved on). */
  | 'stale'
  | 'gameOver'
  /** Not connected: the intent was not sent. */
  | 'offline'
  /** Sent, then the connection dropped before the answer: the resync after the reconnect tells. */
  | 'unconfirmed'
  /** Sent, but the server did not answer in time. */
  | 'timeout'
  /** Too many requests in a short time (server rate limit). */
  | 'rateLimited'
  /** The server refused the request without saying why (strict validation). */
  | 'invalid';

/** Default English text per code (used when the server gives none). */
export const REJECTION_MESSAGES: Record<RejectionReason, string> = {
  notYourTurn: 'Not your turn!',
  notEnoughMana: 'Not enough mana!',
  boardFull: 'Your board is full!',
  heroPowerUsed: 'Hero ability already used this turn!',
  alreadyAttacked: 'This unit has already attacked this turn!',
  cannotAttack: 'That unit cannot attack right now.',
  frozen: 'Frozen units cannot attack!',
  mustAttackTaunt: 'You must attack a Taunt unit first!',
  noValidTarget: 'There is no valid target for that.',
  invalidTarget: 'That is not a valid target.',
  targetRequired: 'Choose a target first.',
  secretActive: 'You already have this secret active!',
  unplayable: 'That card cannot be played.',
  stale: 'That card or unit is no longer there.',
  gameOver: 'The game is over.',
  offline: 'Not connected to the server. Your action was not sent.',
  unconfirmed: 'Connection lost — checking your last action.',
  timeout: 'The server did not answer. Your action may not have been played.',
  rateLimited: 'Too many actions at once. Please slow down.',
  invalid: 'That action is not allowed.',
};

export const REJECTION_REASONS = Object.keys(REJECTION_MESSAGES) as RejectionReason[];

/** The domain code (PROTOCOL §2.2) for each net-level reason. */
export const DOMAIN_REJECTION_CODES: Readonly<Record<RejectionReason, RejectionCode>> = {
  notYourTurn: 'NOT_YOUR_TURN',
  notEnoughMana: 'NOT_ENOUGH_MANA',
  boardFull: 'BOARD_FULL',
  heroPowerUsed: 'ABILITY_ALREADY_USED',
  alreadyAttacked: 'UNIT_CANNOT_ATTACK',
  cannotAttack: 'UNIT_CANNOT_ATTACK',
  frozen: 'UNIT_FROZEN',
  mustAttackTaunt: 'TAUNT_BLOCKS',
  noValidTarget: 'NO_VALID_TARGET',
  invalidTarget: 'INVALID_TARGET',
  targetRequired: 'TARGET_REQUIRED',
  secretActive: 'SECRET_ALREADY_ACTIVE',
  unplayable: 'INVALID_REQUEST',
  stale: 'INVALID_REQUEST',
  gameOver: 'GAME_OVER',
  offline: 'UNKNOWN',
  unconfirmed: 'UNKNOWN',
  timeout: 'TIMEOUT',
  rateLimited: 'RATE_LIMITED',
  invalid: 'INVALID_REQUEST',
};

/** A `rejected` match message: domain code + net reason + text (default text per reason). */
export function rejectedMessage(reason: RejectionReason, message?: string | null, intentId?: string | null): Extract<MatchMessage, { type: 'rejected' }> {
  return {
    type: 'rejected',
    code: DOMAIN_REJECTION_CODES[reason],
    reason,
    message: message || REJECTION_MESSAGES[reason],
    ...(intentId ? { intentId } : {}),
  };
}
