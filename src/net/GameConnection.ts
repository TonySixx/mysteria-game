import type { Unsubscribe } from '../core/emitter';
import type { GameEvent } from '../domain/events';
import type { EmoteId, Intent } from '../domain/intents';
import type { GameSnapshot } from '../domain/snapshot';
import type { Side } from '../domain/types';

/**
 * What a running match hears from the server, in DOMAIN terms. Produced by
 * `src/net/protocol` (real server), `MockGameConnection` (scripts) or a recording replayer.
 */
export type MatchMessage =
  /** A server push: the events since the previous push and the authoritative state after them. */
  | { type: 'batch'; events: GameEvent[]; snapshot: GameSnapshot }
  /** Full state without animation (join, reconnect without usable events). */
  | {
      type: 'snapshot';
      snapshot: GameSnapshot;
      reason: 'join' | 'reconnect' | 'resync';
      /** Events that came with a first snapshot: already reflected in it, usable for an intro only. */
      intro?: GameEvent[];
    }
  /** Server said no (invalid move). `intentId` when the protocol can correlate it. */
  | { type: 'rejected'; message: string; intentId?: string }
  /** Informational toast for this player (e.g. "Card X was burned because your hand was full!"). */
  | { type: 'notice'; message: string }
  | { type: 'chat'; sender: string; text: string; own: boolean; timestamp: number }
  | { type: 'emote'; side: Side; emote: EmoteId }
  | { type: 'opponentConnection'; status: 'disconnected' | 'reconnected' | 'abandoned'; secondsLeft?: number }
  /** Gold and challenge progress after the game (shown on the result screen). */
  | { type: 'rewards'; rewards: MatchRewards }
  | { type: 'connection'; status: 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed' };

export interface MatchRewards {
  gold: number;
  completedChallenges: Array<{ name: string; rewardGold: number }>;
  challengeProgress: Array<{ name: string; progress: number; target: number }>;
}

/**
 * One match's link to the server. The match layer only ever sees this interface:
 * swapping the real socket for a script or a recording changes nothing above it.
 */
export interface GameConnection {
  subscribe(listener: (message: MatchMessage) => void): Unsubscribe;
  send(intent: Intent): void;
  /** Ask for the state + events missed since `lastSeq` (after a desync or tab wake-up). */
  requestResync(lastSeq: number): void;
  close(): void;
}
