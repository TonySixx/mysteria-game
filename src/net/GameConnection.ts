import type { Unsubscribe } from '../core/emitter';
import type { GameEvent } from '../domain/events';
import type { EmoteId, Intent, RejectionCode } from '../domain/intents';
import type { GameSnapshot } from '../domain/snapshot';
import type { Side } from '../domain/types';
import type { RejectionReason } from './rejections';

export type { RejectionReason } from './rejections';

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
  /**
   * Server said no (invalid move), or the intent could not be sent / was not answered.
   * `intentId` when it can be correlated with the intent; `code` (domain, PROTOCOL §2.2) for
   * icons, sounds and which piece shakes; `reason` the finer net-level cause (offline, stale…);
   * `message` is plain English text for a toast. Build it with `rejectedMessage`.
   */
  | { type: 'rejected'; message: string; intentId?: string; code?: RejectionCode; reason?: RejectionReason }
  /** Informational toast for this player, plain text (e.g. "Card X was burned because your hand was full!"). */
  | { type: 'notice'; message: string }
  | { type: 'chat'; sender: string; text: string; own: boolean; timestamp: number }
  | { type: 'emote'; side: Side; emote: EmoteId }
  /**
   * The opponent's link. `disconnected` comes with the seconds left before the game is
   * awarded to us (`secondsLeft`, counted down by the HUD from the moment it arrives);
   * `abandoned` = they did not come back (the final snapshot follows with reason `disconnect`).
   */
  | { type: 'opponentConnection'; status: 'disconnected' | 'reconnected' | 'abandoned'; secondsLeft?: number }
  /** Gold and challenge progress after the game (shown on the result screen). */
  | { type: 'rewards'; rewards: MatchRewards }
  /**
   * Our own link. `reconnecting`: the socket dropped and is being restored (show a banner);
   * `connected`: back in the game (a resync follows); `reconnectFailed`: the server no longer
   * has this game (it ended or the server restarted) — return to the menu (PARITY 82);
   * `lost`: the session was closed for good (signed out, version or auth refused).
   */
  | { type: 'connection'; status: 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed' };

export interface MatchRewards {
  gold: number;
  completedChallenges: Array<{ name: string; rewardGold: number }>;
  challengeProgress: Array<{ name: string; progress: number; target: number }>;
  /** 2.0 summary (absent from 1.x servers). */
  result?: 'win' | 'loss' | 'draw';
  goldBalance?: number;
  /** Server text explaining the reward (plain text). */
  message?: string;
  /** False when the game paid nothing (`blockedReason` says why). */
  countsForRewards?: boolean;
  blockedReason?: 'shortGame' | 'sameOpponentCap' | null;
  /** PvP only. */
  rank?: { before: number; after: number; delta: number };
  unlockedCardBacks?: Array<{ id: number; slug: string; name: string; rarity: string }>;
  /** The result was recorded late (after the game screen may have closed). */
  delayed?: boolean;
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
