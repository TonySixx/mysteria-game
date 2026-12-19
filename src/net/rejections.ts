/**
 * Why the server (or the connection on its behalf) refused a player intent. Domain-level: the
 * HUD picks icons/sounds by `code` and shows `message` as plain text (English, PARITY 76).
 * `src/net/protocol/serverText.ts` maps the server's texts onto these codes; the mock
 * connection produces the same codes and messages so the HUD can be built without a server.
 */
export type RejectionCode =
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
  /** Sent, but the server did not answer in time. */
  | 'timeout'
  /** Too many requests in a short time (server rate limit). */
  | 'rateLimited'
  /** The server refused the request without saying why (strict validation). */
  | 'invalid';

/** Default English text per code (used when the server gives none). */
export const REJECTION_MESSAGES: Record<RejectionCode, string> = {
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
  timeout: 'The server did not answer. Your action may not have been played.',
  rateLimited: 'Too many actions at once. Please slow down.',
  invalid: 'That action is not allowed.',
};

export const REJECTION_CODES = Object.keys(REJECTION_MESSAGES) as RejectionCode[];
