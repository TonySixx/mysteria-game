import type { TargetRef } from './entities';
import type { InstanceId } from './types';

/** Emotes are a 2.0 addition; the server must relay them (see WORK-PACKAGES WP-SRV-GAME). */
export type EmoteId = 'greetings' | 'wellPlayed' | 'thanks' | 'wow' | 'oops' | 'threaten';

/**
 * What the local player asks the server to do. Domain-level: `src/net/protocol` turns
 * these into wire messages (hand/board indexes for the current server, ids later).
 * `intentId` lets the interaction layer match a rejection to the gesture that caused it.
 */
export type Intent =
  | { type: 'playCard'; intentId: string; cardId: InstanceId; handIndex: number; position?: number; target?: TargetRef }
  | { type: 'attack'; intentId: string; attackerId: InstanceId; target: TargetRef }
  | { type: 'heroPower'; intentId: string; target?: TargetRef }
  | { type: 'endTurn'; intentId: string }
  | { type: 'surrender'; intentId: string }
  | { type: 'chat'; intentId: string; text: string }
  | { type: 'emote'; intentId: string; emote: EmoteId };

export type IntentType = Intent['type'];

/**
 * Why the server refused an intent (`code` of a rejected answer, PROTOCOL §2.2). The board
 * shakes the right piece and the HUD shows a precise message from it.
 */
export type RejectionCode =
  | 'INVALID_REQUEST'
  | 'NOT_YOUR_TURN'
  | 'GAME_OVER'
  | 'NOT_ENOUGH_MANA'
  | 'BOARD_FULL'
  | 'SECRET_ALREADY_ACTIVE'
  | 'NO_VALID_TARGET'
  | 'TARGET_REQUIRED'
  | 'INVALID_TARGET'
  | 'UNIT_FROZEN'
  | 'UNIT_CANNOT_ATTACK'
  | 'TAUNT_BLOCKS'
  | 'ABILITY_ALREADY_USED'
  | 'EMOTE_UNKNOWN'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UNKNOWN';

export const REJECTION_CODES: readonly RejectionCode[] = [
  'INVALID_REQUEST',
  'NOT_YOUR_TURN',
  'GAME_OVER',
  'NOT_ENOUGH_MANA',
  'BOARD_FULL',
  'SECRET_ALREADY_ACTIVE',
  'NO_VALID_TARGET',
  'TARGET_REQUIRED',
  'INVALID_TARGET',
  'UNIT_FROZEN',
  'UNIT_CANNOT_ATTACK',
  'TAUNT_BLOCKS',
  'ABILITY_ALREADY_USED',
  'EMOTE_UNKNOWN',
  'RATE_LIMITED',
  'TIMEOUT',
  'UNKNOWN',
];

/** Narrows a wire string to a known code (`UNKNOWN` otherwise). */
export function toRejectionCode(value: unknown): RejectionCode {
  return typeof value === 'string' && (REJECTION_CODES as readonly string[]).includes(value) ? (value as RejectionCode) : 'UNKNOWN';
}

let intentCounter = 0;

/** Unique within a page session; good enough to correlate a reply. */
export function nextIntentId(): string {
  intentCounter += 1;
  return `i${intentCounter}`;
}
