/**
 * `GameConnection` for one game on the real server. Part of the wire-aware module
 * (`src/net/protocol/`); the match layer only sees `GameConnection` / `MatchMessage`.
 *
 * The socket itself belongs to the session (`src/net/session`): it routes the game's server
 * messages here (`receive`), tells the link state (`setLink`), and sends through `GameLink`.
 * This class owns everything per game:
 *  - wire → domain (`readGameState`): join snapshot + intro, batches, late/duplicate messages
 *    (never regresses to an older state), draw and fatigue carried over;
 *  - a gap in the event stream first asks the server for the missing events (`resync` with our
 *    `lastEventSeq`, §6.2) and falls back to the snapshot only when they do not come (review B2);
 *  - intents → wire against the last authoritative view, each with a `requestId`. Answers are
 *    matched by the server's echo (`replies` / `replyTo`, agreed contract) or — on servers
 *    without it — by order: the first reply without new events after `send()` is the refusal
 *    (review A2). Unanswered intents time out. Every refusal becomes `rejected { intentId }`;
 *  - notifications are deduplicated (by id, or by consecutive text on servers that repeat
 *    them, review A3) and become `notice`s;
 *  - chat (ownership by the server's `senderSide`), emotes, opponent link, rewards, game over
 *    (`gameEnded` is emitted at once — the server forgets the game 5 s after the end, B11);
 *  - malformed messages are reported (`log.error`, `stats`) and repaired with a resync (B3);
 *  - messages produced before the match layer subscribed are queued and delivered on the first
 *    `subscribe`; a later subscriber starts from the current snapshot (review A1).
 * Listener errors are caught and logged; nothing here throws into the caller.
 */
import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';
import type { EmoteId, Intent } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameConnection, MatchMessage } from '../GameConnection';
import { REJECTION_MESSAGES, type RejectionCode } from '../rejections';
import { realTimers, type Timers } from '../timers';
import { classifyServerText, rejectionCodeOf } from './serverText';
import { isGameState, readGameState, requestIdOf, rewardsFromWire, serverError, type ReadResult, type ServerNotice, type SnapshotContext } from './toDomain';
import { translateIntent, withRequestId, type WireCommand } from './toWire';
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
  /** Adopt the snapshot when the events of a gap do not arrive within this time (ms). Default 2000. */
  gapTimeoutMs?: number;
  timers?: Timers;
  /** First game over seen (final snapshot): the session updates presence. Called once. */
  onGameOver?: (connection: SocketGameConnection) => void;
  /** `close()` was called. */
  onClose?: (connection: SocketGameConnection) => void;
}

/** Counters for diagnostics (dev overlay, tests, the live recorder). */
export interface ConnectionStats {
  /** `gameState`s that could not be read at all (dropped, resync asked). */
  malformed: number;
  /** Events the adapter could not map (became `unknown`; the snapshot repaired them). */
  unreadableEvents: number;
  /** Gaps closed by fetching the missing events. */
  gapsRecovered: number;
  /** Gaps that ended with the board snapping to the snapshot. */
  gapFallbacks: number;
  /** Intents bounced because the server did not answer. */
  timeouts: number;
  /** Intents refused by the server. */
  rejections: number;
}

/** Intents the server answers (a state with events = accepted; none / a reason = refused). */
const ANSWERED_INTENTS = new Set<Intent['type']>(['playCard', 'attack', 'heroPower', 'endTurn']);

const EMOTES: readonly EmoteId[] = ['greetings', 'wellPlayed', 'thanks', 'wow', 'oops', 'threaten'];

interface PendingIntent {
  intentId: string;
  type: Intent['type'];
  requestId: number;
  timer: unknown;
}

interface Answer {
  pending: PendingIntent;
  refused: boolean;
  code: RejectionCode | null;
  text: string | null;
}

const DEFAULT_INTENT_TIMEOUT_MS = 5000;
const DEFAULT_GAP_TIMEOUT_MS = 2000;

/** Don't ask for another resync while one asked less than this long ago is unanswered. */
const RESYNC_COOLDOWN_MS = 1000;

/** Request ids are unique per page, so a late answer never matches another connection's intent. */
let lastRequestId = 0;
function nextRequestId(): number {
  lastRequestId = lastRequestId >= Number.MAX_SAFE_INTEGER ? 1 : lastRequestId + 1;
  return lastRequestId;
}

export class SocketGameConnection implements GameConnection {
  readonly gameId: string;
  readonly isAIGame: boolean | null;
  private readonly link: GameLink;
  private readonly timers: Timers;
  private readonly intentTimeoutMs: number;
  private readonly gapTimeoutMs: number;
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
  /** A gap is being closed: states that arrived meanwhile wait here (oldest first). */
  private gap: { held: WireGameState[]; timer: unknown } | null = null;
  /** The server echoes request ids (agreed contract): answers are matched exactly, never by order. */
  private echoSeen = false;
  private lastNoticeId: string | null = null;
  private previousNoticeText: string | null = null;
  private readonly counters: ConnectionStats = { malformed: 0, unreadableEvents: 0, gapsRecovered: 0, gapFallbacks: 0, timeouts: 0, rejections: 0 };

  constructor(opts: SocketGameConnectionOptions) {
    this.gameId = opts.gameId;
    this.isAIGame = opts.isAIGame;
    this.link = opts.link;
    this.timers = opts.timers ?? realTimers;
    this.intentTimeoutMs = opts.intentTimeoutMs ?? DEFAULT_INTENT_TIMEOUT_MS;
    this.gapTimeoutMs = opts.gapTimeoutMs ?? DEFAULT_GAP_TIMEOUT_MS;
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
    } else if (this.latest) {
      // A later listener has no base for the next batch: start it from the current state.
      this.deliver(listener, { type: 'snapshot', snapshot: this.latest, reason: 'resync' });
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
    const answered = ANSWERED_INTENTS.has(intent.type);
    const requestId = answered || intent.type === 'surrender' ? nextRequestId() : null;
    const command = requestId === null ? translated.command : withRequestId(translated.command, requestId);
    if (!this.emitCommand(command)) return this.reject(intent.intentId, 'offline');
    if (answered && requestId !== null) {
      const timer = this.timers.setTimeout(() => this.onIntentTimeout(intent.intentId), this.intentTimeoutMs);
      this.pending.push({ intentId: intent.intentId, type: intent.type, requestId, timer });
    }
  }

  /**
   * Asks for the state and the events after `lastSeq` (gap, tab wake-up, desync). When the
   * caller holds less than we delivered, the answer restarts from its `lastSeq`, so the batch it
   * gets begins at `lastSeq + 1` (WP-MATCH contract item 5).
   */
  requestResync(lastSeq?: number): void {
    if (this.closed || this.linkStatus !== 'connected') return;
    const behind = typeof lastSeq === 'number' && Number.isInteger(lastSeq) && lastSeq >= 0 && this.seq !== null && lastSeq < this.seq;
    const now = this.timers.now();
    if (!behind && now - this.resyncAskedAt < RESYNC_COOLDOWN_MS) return;
    if (behind) this.seq = lastSeq;
    this.askResync();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending) this.timers.clearTimeout(p.timer);
    this.pending = [];
    this.endGap();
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

  get stats(): Readonly<ConnectionStats> {
    return { ...this.counters };
  }

  /**
   * Seeds a connection that replaces a closed one for a game that is still running (the
   * session's `resumeGame`): the state is adopted as a `reconnect` snapshot, without intro.
   */
  seed(state: WireGameState): void {
    if (this.closed || this.seq !== null) return;
    this.onGameState(state, 'seed');
  }

  /** A server message for this game. Malformed payloads are reported and repaired by a resync. */
  receive(name: GameScopedMessageName, payload: unknown): void {
    if (this.closed) return;
    try {
      this.handle(name, payload);
    } catch (err) {
      this.malformed(`failed to read "${name}"`, err);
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
      this.flushGap();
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
        const data = payload as { sender?: unknown; message?: unknown; timestamp?: unknown; senderSide?: unknown } | null;
        if (!data || typeof data.message !== 'string' || typeof data.sender !== 'string') return;
        // Agreed `senderSide` (B4); without it (b2c036a) the server-assigned name is compared.
        const own =
          data.senderSide === 'self' || data.senderSide === 'opponent'
            ? data.senderSide === 'self'
            : this.latest !== null && data.sender === this.latest.players.self.username;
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
        if (error.replyTo !== null) this.echoSeen = true;
        // Agreed echo first; b2c036a answers in order (attack / hero power out of turn…).
        const answered = error.replyTo !== null ? this.takePending(error.replyTo) : this.echoSeen ? undefined : this.pending.shift();
        if (answered) this.timers.clearTimeout(answered.timer);
        const code = error.code ?? (answered ? 'invalid' : null);
        if (answered) this.counters.rejections += 1;
        this.emit({
          type: 'rejected',
          message: error.message,
          ...(answered ? { intentId: answered.intentId } : {}),
          ...(code ? { code } : {}),
        });
        return;
      }
    }
  }

  private onGameState(raw: unknown, mode: 'live' | 'reconnect' | 'seed'): void {
    if (!isGameState(raw)) {
      this.malformed('dropped a malformed gameState', raw);
      return;
    }
    if (String(raw.gameId) !== this.gameId) {
      log.warn('net', `dropped a gameState of another game (${String(raw.gameId)})`);
      return;
    }
    const reconnect = mode !== 'live';
    const read = readGameState(raw, { lastSeq: this.seq, reconnect, context: this.context });
    if (read.kind === 'late') return;
    if (read.kind === 'gap' && mode === 'live' && this.linkStatus === 'connected') {
      if (this.gap) {
        // Still missing events: keep it until the answer to our resync comes (or the timeout).
        this.gap.held.push(raw);
        return;
      }
      if (this.resyncsInFlight === 0) {
        // Ask for the events between what we hold and this state before snapping (B2).
        this.gap = { held: [raw], timer: this.timers.setTimeout(() => this.onGapTimeout(), this.gapTimeoutMs) };
        this.askResync();
        return;
      }
      // A resync of ours is already out and this still does not connect: snap (below).
    }
    const closesGap = this.gap !== null && read.kind !== 'gap';
    this.apply(raw, read, mode);
    if (closesGap) {
      // The missing events came: replay what was held meanwhile (late ones drop out).
      this.counters.gapsRecovered += 1;
      this.flushGap();
    }
  }

  private apply(raw: WireGameState, read: ReadResult, mode: 'live' | 'reconnect' | 'seed'): void {
    if (!read.snapshot) return;
    this.seq = read.lastSeq;
    this.context = read.context;
    this.latest = read.snapshot;
    this.latestWire = raw;
    if (read.unreadable.length > 0) {
      this.counters.unreadableEvents += read.unreadable.length;
      for (const e of read.unreadable) log.error('net', 'unreadable event (the snapshot repairs it)', e.type === 'unknown' ? e.raw : e);
    }
    if (read.kind === 'gap') this.counters.gapFallbacks += 1;

    if (mode === 'reconnect') {
      // The reconnect answer is a full resync: skip the resync the match layer asks for on
      // `connected` (cooldown, review B1).
      this.resyncAskedAt = this.timers.now();
      this.resyncsInFlight = 0;
    }

    const answers = mode === 'live' ? this.answersOf(raw, read) : [];
    const notice = this.freshNotice(read.notification);
    const noticeText = notice ? classifyServerText(notice.code, notice.text) : null;

    // Refusals first, so events in the same message (Hand of Fate becoming a Fate Token while
    // a play is refused, §2.2) are not taken as the move's result.
    let explained = false;
    for (const answer of answers) {
      if (!answer.refused) continue;
      const code = answer.code ?? noticeText?.code ?? 'invalid';
      const message = answer.text ? classifyServerText(answer.code, answer.text).message : noticeText?.code ? noticeText.message : REJECTION_MESSAGES[code];
      explained = explained || noticeText !== null;
      this.counters.rejections += 1;
      this.emit({ type: 'rejected', intentId: answer.pending.intentId, code, message });
    }
    if (noticeText && !explained) {
      // A refusal reason without a move of ours in flight (e.g. answered after our timeout).
      if (noticeText.code && read.unchanged) this.emit({ type: 'rejected', code: noticeText.code, message: noticeText.message });
    }
    for (const message of read.messages) this.emit(message);
    if (noticeText && !explained && !(noticeText.code && read.unchanged)) this.emit({ type: 'notice', message: noticeText.message });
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

  /**
   * Which of our intents this state answers, and how. With the agreed echo (`replies`, or
   * `replyTo`) exactly; otherwise by order: a resync we asked for, or our oldest intent.
   */
  private answersOf(raw: WireGameState, read: ReadResult): Answer[] {
    const notice = read.notification;
    const noticeCode = notice ? classifyServerText(notice.code, notice.text).code : null;
    const noticeIsNew = notice !== null && this.isNewNotice(notice);
    if (Array.isArray(raw.replies) || requestIdOf(raw.replyTo) !== null) this.echoSeen = true;
    if (Array.isArray(raw.replies)) {
      const answers: Answer[] = [];
      for (const reply of raw.replies as unknown[]) {
        if (typeof reply !== 'object' || reply === null) continue;
        const r = reply as { requestId?: unknown; ok?: unknown; code?: unknown; text?: unknown };
        const id = requestIdOf(r.requestId);
        const pending = id === null ? undefined : this.takePending(id);
        if (!pending) continue;
        const text = typeof r.text === 'string' && r.text.trim() ? r.text.trim() : null;
        const code = rejectionCodeOf(typeof r.code === 'string' ? r.code : null) ?? (text ? classifyServerText(null, text).code : null);
        answers.push({ pending, refused: r.ok === false, code, text });
      }
      return answers;
    }
    const replyTo = requestIdOf(raw.replyTo);
    let pending: PendingIntent | undefined;
    if (replyTo !== null) {
      pending = this.takePending(replyTo);
    } else if (this.resyncsInFlight > 0 && (read.unchanged || this.pending.length === 0 || this.echoSeen)) {
      this.resyncsInFlight -= 1;
      if (this.resyncsInFlight === 0) this.resyncAskedAt = -Infinity;
      return [];
    } else if (this.echoSeen) {
      return []; // a state that answers none of our requests (the opponent's move…)
    } else {
      pending = this.pending.shift();
      if (pending) this.timers.clearTimeout(pending.timer);
    }
    if (!pending) return [];
    // Nothing happened, or a new refusal reason came with unrelated events (Hand of Fate).
    const refused = read.unchanged || (noticeIsNew && noticeCode !== null);
    return [{ pending, refused, code: refused ? noticeCode : null, text: null }];
  }

  /** The notification when it is new (by id, or a text different from the previous state's). */
  private freshNotice(notice: ServerNotice | null): ServerNotice | null {
    const fresh = notice !== null && this.isNewNotice(notice) ? notice : null;
    if (notice?.id) this.lastNoticeId = notice.id;
    this.previousNoticeText = notice && notice.id === null ? notice.text : null;
    return fresh;
  }

  private isNewNotice(notice: ServerNotice): boolean {
    return notice.id !== null ? notice.id !== this.lastNoticeId : notice.text !== this.previousNoticeText;
  }

  private takePending(requestId: number): PendingIntent | undefined {
    const index = this.pending.findIndex((p) => p.requestId === requestId);
    if (index === -1) return undefined;
    const [pending] = this.pending.splice(index, 1);
    this.timers.clearTimeout(pending.timer);
    return pending;
  }

  private onGapTimeout(): void {
    const gap = this.gap;
    if (!gap) return;
    gap.timer = null;
    this.flushGap(true);
  }

  /**
   * Ends a gap wait: replays the held states in order. `snap`: the missing events did not come
   * — adopt the newest held state as a snapshot (the old behaviour, now the fallback).
   */
  private flushGap(snap = false): void {
    const gap = this.gap;
    if (!gap) return;
    this.endGap();
    const held = gap.held;
    if (snap && held.length > 0) {
      const newest = held[held.length - 1];
      const read = readGameState(newest, { lastSeq: this.seq, reconnect: false, context: this.context });
      if (read.kind !== 'late') this.apply(newest, read, 'live');
      return;
    }
    for (const state of held) {
      if (this.closed) return;
      const read = readGameState(state, { lastSeq: this.seq, reconnect: false, context: this.context });
      // Covered by the answer that closed the gap: nothing new to deliver.
      if (read.kind === 'late' || (read.kind === 'unchanged' && !read.notification)) continue;
      this.apply(state, read, 'live');
    }
  }

  private endGap(): void {
    if (!this.gap) return;
    if (this.gap.timer !== null) this.timers.clearTimeout(this.gap.timer);
    this.gap = null;
  }

  private askResync(): void {
    this.resyncAskedAt = this.timers.now();
    if (this.link.emit('resync', this.seq === null ? {} : { lastEventSeq: this.seq })) this.resyncsInFlight += 1;
  }

  private malformed(what: string, detail: unknown): void {
    this.counters.malformed += 1;
    log.error('net', `${what} (asking the server for the state)`, detail);
    this.requestResync();
  }

  private onIntentTimeout(intentId: string): void {
    const index = this.pending.findIndex((p) => p.intentId === intentId);
    if (index === -1) return;
    this.pending.splice(index, 1);
    this.counters.timeouts += 1;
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
