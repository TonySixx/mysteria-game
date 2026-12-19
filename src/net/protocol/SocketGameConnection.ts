/**
 * `GameConnection` for one game on the real server. Part of the wire-aware module
 * (`src/net/protocol/`); the match layer only sees `GameConnection` / `MatchMessage`.
 *
 * The socket itself belongs to the session (`src/net/session`): it routes the game's server
 * messages here (`receive`), tells the link state (`setLink`), and sends through `GameLink`.
 * This class owns everything per game:
 *  - wire → domain (`readGameState`): join snapshot + intro, batches, gaps, late/duplicate
 *    messages (never regresses to an older state), draw and fatigue carried over;
 *  - intents → wire against the last authoritative view; intents that cannot be sent, are
 *    refused by the server (an `error`, or a reply without events) or are not answered in time
 *    become typed `rejected` messages correlated by `intentId`;
 *  - chat, emotes, opponent link, rewards, game over (`gameEnded` is emitted at once — the
 *    server forgets the game 5 s after the end, PARITY B11);
 *  - messages produced before the match layer subscribed are queued and delivered on the
 *    first `subscribe`, so a screen may attach a moment after the game started.
 * Listener errors are caught and logged; nothing here throws into the caller.
 */
import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';
import type { Intent } from '../../domain/intents';
import type { EmoteId } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameConnection, MatchMessage } from '../GameConnection';
import { REJECTION_MESSAGES, type RejectionCode } from '../rejections';
import { realTimers, type Timers } from '../timers';
import { isGameState, readGameState, rewardsFromWire, serverError, type SnapshotContext } from './toDomain';
import { translateIntent, type WireCommand } from './toWire';
import { readServerText } from './serverText';
import type { GameScopedMessageName, WireClientMessageName, WireClientMessages, WireGameState, WireRewards } from './wire';

/** How the connection sends; implemented by the session over its socket. */
export interface GameLink {
  /** Sends one message; returns false when the socket is not connected (nothing sent). */
  emit<K extends WireClientMessageName>(name: K, payload: WireClientMessages[K]): boolean;
}

/** State of the link as the game sees it (set by the session). */
export type LinkStatus = 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed';

export interface SocketGameConnectionOptions {
  gameId: string;
  /** Known from how the game was started; null when unknown (e.g. resumed after a reload). */
  isAIGame: boolean | null;
  link: GameLink;
  /** Bounce an intent the server did not answer within this time (ms). Default 5000. */
  intentTimeoutMs?: number;
  timers?: Timers;
  /** First game over seen (final snapshot): the session updates presence. Called once. */
  onGameOver?: (connection: SocketGameConnection) => void;
  /** `close()` was called. */
  onClose?: (connection: SocketGameConnection) => void;
}

/** Intents the server answers with a `gameState` (events = accepted, none = refused). */
const ANSWERED_INTENTS = new Set<Intent['type']>(['playCard', 'attack', 'heroPower', 'endTurn']);

const EMOTES: readonly EmoteId[] = ['greetings', 'wellPlayed', 'thanks', 'wow', 'oops', 'threaten'];

interface PendingIntent {
  intentId: string;
  type: Intent['type'];
  timer: unknown;
}

const DEFAULT_INTENT_TIMEOUT_MS = 5000;

/** Don't ask for another resync while one asked less than this long ago is unanswered. */
const RESYNC_COOLDOWN_MS = 1000;

export class SocketGameConnection implements GameConnection {
  readonly gameId: string;
  readonly isAIGame: boolean | null;
  private readonly link: GameLink;
  private readonly timers: Timers;
  private readonly intentTimeoutMs: number;
  private readonly onGameOver?: (connection: SocketGameConnection) => void;
  private readonly onClose?: (connection: SocketGameConnection) => void;

  private listeners = new Set<(message: MatchMessage) => void>();
  /** Messages produced while nobody listened (delivered on the first subscribe). */
  private queue: MatchMessage[] = [];
  private everSubscribed = false;
  private closed = false;

  private seq: number | null = null;
  private context: SnapshotContext;
  private latest: GameSnapshot | null = null;
  private latestWire: WireGameState | null = null;
  private pending: PendingIntent[] = [];
  private linkStatus: LinkStatus = 'connected';
  private over = false;
  private gameEndedSent = false;
  private resyncAskedAt = -Infinity;
  private resyncsInFlight = 0;

  constructor(opts: SocketGameConnectionOptions) {
    this.gameId = opts.gameId;
    this.isAIGame = opts.isAIGame;
    this.link = opts.link;
    this.timers = opts.timers ?? realTimers;
    this.intentTimeoutMs = opts.intentTimeoutMs ?? DEFAULT_INTENT_TIMEOUT_MS;
    this.onGameOver = opts.onGameOver;
    this.onClose = opts.onClose;
    this.context = opts.isAIGame === null ? {} : { isAIGame: opts.isAIGame };
  }

  // ── GameConnection ────────────────────────────────────────────────────────

  subscribe(listener: (message: MatchMessage) => void): Unsubscribe {
    if (this.closed) return () => undefined;
    this.listeners.add(listener);
    if (!this.everSubscribed) {
      this.everSubscribed = true;
      const queued = this.queue;
      this.queue = [];
      for (const message of queued) this.deliver(listener, message);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(intent: Intent): void {
    if (this.closed) return;
    if (this.over && intent.type !== 'chat') return this.reject(intent.intentId, 'gameOver');
    if (this.linkStatus !== 'connected') return this.reject(intent.intentId, 'offline');
    if (!this.latest) return this.reject(intent.intentId, 'stale');
    const translated = translateIntent(intent, this.latest);
    if (!translated.ok) return this.reject(intent.intentId, translated.code);
    if (!this.emitCommand(translated.command)) return this.reject(intent.intentId, 'offline');
    if (ANSWERED_INTENTS.has(intent.type)) {
      const timer = this.timers.setTimeout(() => this.onIntentTimeout(intent.intentId), this.intentTimeoutMs);
      this.pending.push({ intentId: intent.intentId, type: intent.type, timer });
    }
  }

  /** Asks for the state and the events after what we hold (gap, tab wake-up, reconnect). */
  requestResync(lastSeq?: number): void {
    if (this.closed || this.linkStatus !== 'connected') return;
    const now = this.timers.now();
    if (now - this.resyncAskedAt < RESYNC_COOLDOWN_MS) return;
    this.resyncAskedAt = now;
    // Our own seq is what we delivered; never ask for less than we already hold.
    const held = this.seq ?? (typeof lastSeq === 'number' ? lastSeq : null);
    if (this.link.emit('resync', held === null ? {} : { lastEventSeq: held })) this.resyncsInFlight += 1;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending) this.timers.clearTimeout(p.timer);
    this.pending = [];
    this.sendGameEnded();
    this.listeners.clear();
    this.queue = [];
    try {
      this.onClose?.(this);
    } catch (err) {
      log.warn('net', 'onClose failed', err);
    }
  }

  // ── fed by the session ────────────────────────────────────────────────────

  /** Last event seq delivered to the match layer; null before the first snapshot. */
  get lastSeq(): number | null {
    return this.seq;
  }

  /** Last authoritative snapshot (null before the first `gameState`). */
  get snapshot(): GameSnapshot | null {
    return this.latest;
  }

  /** Last full `gameState` received (the session re-seeds a resumed connection with it). */
  get lastWireState(): WireGameState | null {
    return this.latestWire;
  }

  get isOver(): boolean {
    return this.over;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get linkState(): LinkStatus {
    return this.linkStatus;
  }

  /**
   * Seeds a connection that replaces a closed one for a game that is still running (the
   * session's `resumeGame`): the state is adopted as a `reconnect` snapshot, without intro.
   */
  seed(state: WireGameState): void {
    if (this.closed || this.seq !== null) return;
    this.onGameState(state, 'seed');
  }

  /** A server message for this game. Malformed payloads are logged and dropped. */
  receive(name: GameScopedMessageName, payload: unknown): void {
    if (this.closed) return;
    try {
      this.handle(name, payload);
    } catch (err) {
      log.warn('net', `failed to read "${name}"`, err);
    }
  }

  /** The session's socket changed state. */
  setLink(status: LinkStatus): void {
    if (this.closed || status === this.linkStatus) return;
    const previous = this.linkStatus;
    this.linkStatus = status;
    if (status !== 'connected') {
      this.resyncsInFlight = 0;
      this.resyncAskedAt = -Infinity;
      // The fate of a move in flight is unknown; bounce it now, the resync after the reconnect
      // replays it if the server did play it.
      for (const p of this.pending.splice(0)) {
        this.timers.clearTimeout(p.timer);
        this.emit({ type: 'rejected', intentId: p.intentId, code: 'offline', message: REJECTION_MESSAGES.offline });
      }
    }
    if (status === 'connected' && previous === 'connected') return;
    this.emit({ type: 'connection', status });
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private handle(name: GameScopedMessageName, payload: unknown): void {
    switch (name) {
      case 'gameState':
        this.onGameState(payload, 'live');
        return;
      case 'reconnectedToGame': {
        const data = payload as { gameState?: unknown } | null;
        this.onGameState(data?.gameState, 'reconnect');
        return;
      }
      case 'reconnectFailed':
        this.setLink('reconnectFailed');
        return;
      case 'opponentDisconnected': {
        const data = payload as { remainingTime?: unknown } | null;
        const seconds = typeof data?.remainingTime === 'number' && Number.isFinite(data.remainingTime) ? Math.max(0, data.remainingTime) : undefined;
        this.emit({ type: 'opponentConnection', status: 'disconnected', ...(seconds !== undefined ? { secondsLeft: seconds } : {}) });
        return;
      }
      case 'opponentReconnected':
        this.emit({ type: 'opponentConnection', status: 'reconnected' });
        return;
      case 'gameOver':
        // Legacy: only sent when the opponent's reconnect window ran out (final state follows).
        this.emit({ type: 'opponentConnection', status: 'abandoned' });
        return;
      case 'rewardEarned':
        this.emit({ type: 'rewards', rewards: rewardsFromWire(payload as WireRewards) });
        return;
      case 'chatMessage': {
        const data = payload as { sender?: unknown; message?: unknown; timestamp?: unknown } | null;
        if (!data || typeof data.message !== 'string' || typeof data.sender !== 'string') return;
        const own = this.latest !== null && data.sender === this.latest.players.self.username;
        const timestamp = typeof data.timestamp === 'number' && Number.isFinite(data.timestamp) ? data.timestamp : Date.now();
        this.emit({ type: 'chat', sender: data.sender, text: data.message, own, timestamp });
        return;
      }
      case 'emote': {
        const data = payload as { player?: unknown; emote?: unknown } | null;
        const side = data?.player === 'self' || data?.player === 'opponent' ? data.player : null;
        if (!side || !EMOTES.includes(data?.emote as EmoteId)) return;
        this.emit({ type: 'emote', side, emote: data?.emote as EmoteId });
        return;
      }
      case 'error': {
        const error = serverError(payload);
        const head = this.pending.shift();
        if (head) this.timers.clearTimeout(head.timer);
        this.emit({
          type: 'rejected',
          message: error.message,
          ...(head ? { intentId: head.intentId } : {}),
          ...(error.code ? { code: error.code } : {}),
        });
        return;
      }
    }
  }

  private onGameState(raw: unknown, mode: 'live' | 'reconnect' | 'seed'): void {
    if (!isGameState(raw)) {
      log.warn('net', 'dropped a malformed gameState');
      return;
    }
    if (String(raw.gameId) !== this.gameId) {
      log.warn('net', `dropped a gameState of another game (${String(raw.gameId)})`);
      return;
    }
    const reconnect = mode !== 'live';
    const read = readGameState(raw, { lastSeq: this.seq, reconnect, context: this.context });
    if (!read.snapshot) return; // late message: older than what we hold
    this.seq = read.lastSeq;
    this.context = read.context;
    this.latest = read.snapshot;
    this.latestWire = raw;

    if (mode === 'reconnect') {
      // The reconnect answer is a full resync: skip the resync the match layer asks for on
      // `connected` (cooldown).
      this.resyncAskedAt = this.timers.now();
      this.resyncsInFlight = 0;
    }

    // Replies come in request order: a resync we asked for, or the answer to our intent.
    // (Refusals go only to the sender, §2.2, so the opponent's never reach us.)
    let answered: PendingIntent | undefined;
    if (mode === 'live') {
      if (this.resyncsInFlight > 0 && (read.unchanged || this.pending.length === 0)) {
        this.resyncsInFlight -= 1;
        if (this.resyncsInFlight === 0) this.resyncAskedAt = -Infinity;
      } else if (this.pending.length > 0) {
        answered = this.pending.shift();
      }
    }
    if (answered) this.timers.clearTimeout(answered.timer);
    const text = read.notification ? readServerText(read.notification) : null;
    // Refused: nothing happened (with or without a reason), or a refusal reason came with
    // events that are not the move (Hand of Fate turning into a Fate Token, §2.2). The
    // rejection goes first so the events are not taken as the move's result.
    const refusal: MatchMessage | null =
      answered && (read.unchanged || text?.code)
        ? { type: 'rejected', intentId: answered.intentId, code: text?.code ?? 'invalid', message: text?.message || REJECTION_MESSAGES[text?.code ?? 'invalid'] }
        : text?.code && read.unchanged
          ? // A refusal text without a move of ours in flight (e.g. answered after our timeout).
            { type: 'rejected', code: text.code, message: text.message }
          : null;
    if (refusal) this.emit(refusal);
    for (const message of read.messages) this.emit(message);
    if (text && !refusal) this.emit({ type: 'notice', message: text.message });
    if (mode === 'reconnect' && this.linkStatus !== 'connected') this.setLink('connected');

    if (read.snapshot.result && !this.over) {
      this.over = true;
      for (const p of this.pending.splice(0)) this.timers.clearTimeout(p.timer);
      this.sendGameEnded();
      try {
        this.onGameOver?.(this);
      } catch (err) {
        log.warn('net', 'onGameOver failed', err);
      }
    }
  }

  private onIntentTimeout(intentId: string): void {
    const index = this.pending.findIndex((p) => p.intentId === intentId);
    if (index === -1) return;
    this.pending.splice(index, 1);
    this.emit({ type: 'rejected', intentId, code: 'timeout', message: REJECTION_MESSAGES.timeout });
    this.requestResync();
  }

  private reject(intentId: string, code: RejectionCode): void {
    this.emit({ type: 'rejected', intentId, code, message: REJECTION_MESSAGES[code] });
  }

  private sendGameEnded(): void {
    if (!this.over || this.gameEndedSent) return;
    // The server marks both players `online` only while it still holds the game (5 s).
    this.gameEndedSent = this.link.emit('gameEnded', this.gameId);
  }

  private emitCommand(command: WireCommand): boolean {
    return this.link.emit(command.name, command.payload as never);
  }

  private emit(message: MatchMessage): void {
    if (this.closed) return;
    if (!this.everSubscribed) {
      this.queue.push(message);
      return;
    }
    for (const listener of [...this.listeners]) this.deliver(listener, message);
  }

  private deliver(listener: (message: MatchMessage) => void, message: MatchMessage): void {
    try {
      listener(message);
    } catch (err) {
      log.error('net', `match listener failed on "${message.type}"`, err);
    }
  }
}
