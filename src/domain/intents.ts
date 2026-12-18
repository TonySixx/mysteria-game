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

let intentCounter = 0;

/** Unique within a page session; good enough to correlate a reply. */
export function nextIntentId(): string {
  intentCounter += 1;
  return `i${intentCounter}`;
}
