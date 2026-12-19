import type { Unsubscribe } from '../core/emitter';
import type { GameEvent } from '../domain/events';
import type { EmoteId, Intent, RejectionCode } from '../domain/intents';
import type { GameSnapshot } from '../domain/snapshot';
import type { Side } from '../domain/types';
import type { RejectionReason } from './rejections';

export type { RejectionReason } from './rejections';

/** A combat-log style from the server, camelCased: `selfName`, `opponentName`, `spellName`, `damage`, `heal`, `buff`, `draw`, `mana`, `freeze`, `attack`, `health`… (unknown words pass through; null = plain). */
export type CombatLogStyle = string;

/** One server combat-log line as data (never HTML): the plain text and its styled pieces. */
export interface CombatLogLine {
  text: string;
  segments: Array<{ text: string; style: CombatLogStyle | null }>;
}

/**
 * What a running match hears from the server, in DOMAIN terms. Produced by
 * `src/net/protocol` (real server), `MockGameConnection` (scripts) or a recording replayer.
 *
 * Ordering guarantees of the real connection (`SocketGameConnection`):
 *  - `snapshot.seq` never goes back: an older or repeated server state is dropped;
 *  - a `batch` always continues the previous message: its events run from the previous
 *    `snapshot.seq + 1` to its own `snapshot.seq` without holes (no events: same seq);
 *  - missing events are fetched before anything newer is delivered; when they cannot be had,
 *    a `snapshot` with reason `resync` comes instead. A consumer never sees a gap;
 *  - every event is delivered once, except after `requestResync(lastSeq)` with a lower
 *    `lastSeq`, which re-sends from `lastSeq + 1` on purpose.
 */
export type MatchMessage =
  /**
   * A server push: the events since the previous push and the authoritative state after them.
   * `accepted`: our intents (`intentId`s) this push answers with ok. Present, possibly empty,
   * once the server echoes request ids (protocol v2), so a pending intent can be resolved
   * strictly by id; absent on a server without request ids. `combatLog`: the server's log
   * lines of this push as data (v2 servers with segments).
   */
  | { type: 'batch'; events: GameEvent[]; snapshot: GameSnapshot; accepted?: string[]; combatLog?: CombatLogLine[] }
  /**
   * Full state, start over. `join`: a new game from its start (`intro` = its opening events);
   * `reconnect`: a game joined or rejoined mid-way (page reload, resume, another tab) — never
   * an intro; `resync`: the state after events that could not be fetched.
   */
  | {
      type: 'snapshot';
      snapshot: GameSnapshot;
      reason: 'join' | 'reconnect' | 'resync';
      /** Events that came with a first snapshot: already reflected in it, usable for an intro only. */
      intro?: GameEvent[];
    }
  /**
   * Server said no (invalid move), or the intent could not be sent / was not answered.
   * `intentId` when it answers one of our intents in flight; without it the refusal is not
   * for a move in flight (show it, don't bounce anything); `code` (domain, PROTOCOL §2.2) for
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
  /** False when the game did not count for rank / win-loss record (`blockedReason` says why). */
  countsForStats?: boolean;
  /**
   * Why this player's game did not count fully (PROTOCOL §3.3): `leftEarly` (left a short game:
   * a loss without rewards), `opponentLeftEarly` (nothing counts), `sameOpponentCap`,
   * `aiDailyCap`. null: counted. `shortGame` is never produced (the server sends only the
   * player's own code); it stays in the type for the HUD gallery until that moves to `leftEarly`.
   */
  blockedReason?: 'leftEarly' | 'opponentLeftEarly' | 'sameOpponentCap' | 'aiDailyCap' | 'shortGame' | null;
  /** PvP only. */
  rank?: { before: number; after: number; delta: number };
  unlockedCardBacks?: Array<{ id: number; slug: string; name: string; rarity: string }>;
  /** The result was recorded late (after the game screen may have closed). */
  delayed?: boolean;
  /** False: the result could not be recorded yet (it is retried; `delayed` rewards follow). */
  recorded?: boolean;
}

/**
 * One match's link to the server. The match layer only ever sees this interface:
 * swapping the real socket for a script or a recording changes nothing above it.
 */
export interface GameConnection {
  subscribe(listener: (message: MatchMessage) => void): Unsubscribe;
  send(intent: Intent): void;
  /**
   * Ask for the state + events missed since `lastSeq` (own gap, answer timeout, tab wake-up).
   * Idempotent: calls while a resync or a reconnect is under way are merged into it. The
   * connection itself resyncs after a reconnect; don't call it for `connection: connected`.
   */
  requestResync(lastSeq: number): void;
  close(): void;
}
