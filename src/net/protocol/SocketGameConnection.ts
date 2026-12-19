/**
 * `GameConnection` for one game on the real server. Part of the wire-aware module
 * (`src/net/protocol/`); the match layer only sees `GameConnection` / `MatchMessage`.
 *
 * The socket itself belongs to the session (`src/net/session`): it routes the game's server
 * messages here (`receive`), tells the link state (`setLink`), and sends through `GameLink`.
 * This class owns everything per game:
 *  - wire → domain (`readGameState`): join snapshot + intro (a game seen from its start only),
 *    batches, late/duplicate messages dropped (`snapshot.seq` never goes back), draw and
 *    fatigue carried over. The ordering guarantees are listed on `MatchMessage`;
 *  - a gap in the event stream — also one visible only in `snapshot.seq` — first asks the
 *    server for the missing events (`resync` with our `lastEventSeq`, §6.2); newer states wait,
 *    and the snapshot is adopted only when the events do not come (review B2);
 *  - resyncs are coalesced: one at a time, none while reconnecting (the session's
 *    `attemptReconnect { lastEventSeq }` is the resync of a reconnect);
 *  - intents → wire against the last authoritative view, each with a `requestId`. Answers are
 *    matched by the server's echo (`replies` / `replyTo`, protocol v2) — then every `batch`
 *    names the intents it accepted (`accepted`) — or, on servers without it, by order: the
 *    first reply without new events after `send()` is the refusal (review A2). Replies are
 *    honoured even in states that are not delivered (late, or skipped while closing a gap).
 *    Unanswered intents time out. Every refusal becomes `rejected { intentId }`;
 *  - notifications are shown once: deduplicated by id (or, on servers that repeat a text, by
 *    consecutive text, review A3); a snapshot without a base (reload, resume) shows none;
 *  - chat (ownership by the server's `senderSide`), emotes (answered by `replyTo`), opponent
 *    link, rewards, game over;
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
import { REJECTION_MESSAGES, rejectedMessage, type RejectionReason } from '../rejections';
import { realTimers, type Timers } from '../timers';
import { classifyServerText, rejectionCodeOf } from './serverText';
import { isGameState, readGameState, requestIdOf, rewardsFromWire, serverError, type ReadResult, type ServerNotice, type SnapshotContext } from './toDomain';
import { translateIntent, withRequestId, type WireCommand } from './toWire';
import { WIRE_EMOTES, type GameScopedMessageName, type WireClientMessageName, type WireClientMessages, type WireGameState, type WireRewards } from './wire';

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
  /**
   * The server echoes request ids (protocol v2, which the session's handshake asks for):
   * answers are matched by id only, never by order, so a refusal without an id (a chat or flood
   * refusal) never takes a move in flight. Off: a 1.x server, answered in order.
   */
  echo?: boolean;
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

/** Intents that carry a request id (PROTOCOL §2.3); emotes are tracked once the server echoes. */
const ID_INTENTS = new Set<Intent['type']>(['playCard', 'attack', 'heroPower', 'endTurn', 'surrender', 'emote']);

/** Wire emote name → domain id (§2.4: `well_played` ↔ `wellPlayed`). */
const EMOTE_FROM_WIRE = new Map<string, EmoteId>(Object.entries(WIRE_EMOTES).map(([id, wire]) => [wire, id as EmoteId]));

interface PendingIntent {
  intentId: string;
  type: Intent['type'];
  requestId: number;
  timer: unknown;
}

interface Answer {
  pending: PendingIntent;
  refused: boolean;
  code: RejectionReason | null;
  text: string | null;
}

const DEFAULT_INTENT_TIMEOUT_MS = 5000;
const DEFAULT_GAP_TIMEOUT_MS = 2000;

/** A resync (or a reconnect answer) came less than this long ago: another one adds nothing. */
const RESYNC_COOLDOWN_MS = 1000;

/** An unanswered resync is given up after this long (a new request may then go out). */
const RESYNC_STALE_MS = 3000;

/** Notification ids remembered for deduplication. */
const NOTICE_MEMORY = 64;

/** Shown when the server has no game to return to after a reconnect (§6.1). */
export const GAME_GONE_NOTICE = 'The game ended while you were away.';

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
  private resyncAskedAt = -Infinity;
  private resyncAnsweredAt = -Infinity;
  private resyncsInFlight = 0;
  /** `lastEventSeq` of the resync in flight. */
  private resyncBase: number | null = null;
  /** Intents accepted by a state that was not delivered: named by the next `batch`. */
  private acceptedCarry: string[] = [];
  /** A gap is being closed: states that arrived meanwhile wait here (oldest first). */
  private gap: { held: WireGameState[]; timer: unknown } | null = null;
  /** The server echoes request ids (agreed contract): answers are matched exactly, never by order. */
  private echoSeen = false;
  private seenNoticeIds: string[] = [];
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
    this.echoSeen = opts.echo === true;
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
    // Emotes and surrenders are answered only by servers that echo ids (v2, §2.3).
    const answered = ANSWERED_INTENTS.has(intent.type) || ((intent.type === 'emote' || intent.type === 'surrender') && this.echoSeen);
    const requestId = ID_INTENTS.has(intent.type) ? nextRequestId() : null;
    const command = requestId === null ? translated.command : withRequestId(translated.command, requestId);
    if (!this.emitCommand(command)) return this.reject(intent.intentId, 'offline');
    if (answered && requestId !== null) {
      const timer = this.timers.setTimeout(() => this.onIntentTimeout(intent.intentId), this.intentTimeoutMs);
      this.pending.push({ intentId: intent.intentId, type: intent.type, requestId, timer });
    }
  }

  /**
   * Asks for the state and the events after `lastSeq` (own gap, answer timeout, tab wake-up).
   * Idempotent: ignored while reconnecting (the reconnect resyncs), while a resync is under
   * way (up to 3 s) and within 1 s after one was answered. When the caller holds less than we
   * delivered, the answer restarts from its `lastSeq`, so the batch it gets begins at
   * `lastSeq + 1` (WP-MATCH contract item 5).
   */
  requestResync(lastSeq?: number): void {
    if (this.closed || this.linkStatus !== 'connected') return;
    const behind = typeof lastSeq === 'number' && Number.isInteger(lastSeq) && lastSeq >= 0 && this.seq !== null && lastSeq < this.seq;
    const now = this.timers.now();
    const inFlight = this.resyncsInFlight > 0 && now - this.resyncAskedAt < RESYNC_STALE_MS;
    if (!behind && (inFlight || now - this.resyncAnsweredAt < RESYNC_COOLDOWN_MS)) return;
    if (behind && inFlight && this.resyncBase !== null && this.resyncBase <= lastSeq) return;
    if (behind) this.seq = lastSeq;
    this.askResync();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const p of this.pending) this.timers.clearTimeout(p.timer);
    this.pending = [];
    this.endGap();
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
      this.resyncAnsweredAt = -Infinity;
      this.flushGap();
      // The fate of a move in flight is unknown (the server may have played it): free the
      // input now; the reconnect's events show whether it happened (review L2).
      for (const p of this.pending.splice(0)) {
        this.timers.clearTimeout(p.timer);
        this.emit(rejectedMessage('unconfirmed', null, p.intentId));
      }
      // No game to return to: it ended while we were away, or the server lost it (§6.1).
      if (status === 'reconnectFailed' && !this.over) this.emit({ type: 'notice', message: GAME_GONE_NOTICE });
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
        const data = payload as { player?: unknown; emote?: unknown; replyTo?: unknown } | null;
        // Our own emote, accepted (v2 `replyTo`, §2.4).
        const replyTo = requestIdOf(data?.replyTo);
        if (replyTo !== null) {
          this.echoSeen = true;
          this.takePending(replyTo);
        }
        const side = data?.player === 'self' || data?.player === 'opponent' ? data.player : null;
        const emote = typeof data?.emote === 'string' ? EMOTE_FROM_WIRE.get(data.emote) : undefined;
        if (!side || !emote) return;
        this.emit({ type: 'emote', side, emote });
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
        this.emit(code ? rejectedMessage(code, error.message, answered?.intentId) : { type: 'rejected', message: error.message });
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
    if (read.kind === 'late') {
      // Older than what we hold: never delivered. Its replies still count (review item 1).
      this.settleUndelivered(raw);
      if (mode === 'reconnect') this.onReconnectAnswer();
      return;
    }
    if (read.kind === 'gap' && mode === 'live' && this.linkStatus === 'connected') {
      if (this.gap) {
        // Still missing events: keep it until the answer to our resync comes (or the timeout).
        this.gap.held.push(raw);
        return;
      }
      // Ask for the events between what we hold and this state before going on (B2); a resync
      // already under way brings them too. Newer states wait; after the timeout, snap.
      this.gap = { held: [raw], timer: this.timers.setTimeout(() => this.onGapTimeout(), this.gapTimeoutMs) };
      if (!(this.resyncsInFlight > 0 && this.timers.now() - this.resyncAskedAt < RESYNC_STALE_MS)) this.askResync();
      return;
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

    const answers = mode === 'live' ? this.answersOf(raw, read) : [];
    // A snapshot without a base (reload, resume) is no news: its notification was shown before.
    const notice = this.freshNotice(read.notification, read.kind === 'adopt' && mode !== 'live');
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
      this.emit(rejectedMessage(code, message, answer.pending.intentId));
    }
    // After the end, GAME_OVER refuses what was still on its way (an emote, PROTOCOL §2.4): the
    // moves in flight were settled with the end and the result is on screen; nothing to show.
    const late = this.over && noticeText?.code === 'gameOver';
    if (noticeText && !explained && !late) {
      // A refusal reason without a move of ours in flight (e.g. answered after our timeout).
      if (noticeText.code && read.unchanged) this.emit(rejectedMessage(noticeText.code, noticeText.message));
    }
    const accepted = this.echoSeen ? [...this.acceptedCarry, ...answers.filter((a) => !a.refused).map((a) => a.pending.intentId)] : null;
    for (const message of read.messages) {
      if (message.type === 'batch' && accepted) {
        this.acceptedCarry = [];
        this.emit({ ...message, accepted });
      } else this.emit(message);
    }
    if (noticeText && !explained && !late && !(noticeText.code && read.unchanged)) this.emit({ type: 'notice', message: noticeText.message });
    if (mode === 'reconnect') this.onReconnectAnswer();

    if (read.snapshot.result && !this.over) {
      this.over = true;
      for (const p of this.pending.splice(0)) this.timers.clearTimeout(p.timer);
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
      if (this.resyncsInFlight === 0) {
        this.resyncAskedAt = -Infinity;
        this.resyncAnsweredAt = this.timers.now();
      }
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

  /**
   * The notification when it is new (an id not seen before, or a text different from the
   * previous state's); remembers it. `quiet`: remember only (a snapshot without a base).
   */
  private freshNotice(notice: ServerNotice | null, quiet = false): ServerNotice | null {
    const fresh = notice !== null && !quiet && this.isNewNotice(notice) ? notice : null;
    if (notice?.id && !this.seenNoticeIds.includes(notice.id)) {
      this.seenNoticeIds.push(notice.id);
      if (this.seenNoticeIds.length > NOTICE_MEMORY) this.seenNoticeIds.shift();
    }
    this.previousNoticeText = notice && notice.id === null ? notice.text : null;
    return fresh;
  }

  private isNewNotice(notice: ServerNotice): boolean {
    return notice.id !== null ? !this.seenNoticeIds.includes(notice.id) : notice.text !== this.previousNoticeText;
  }

  /** The reconnect answer is the resync of the reconnect: back to `connected`, no extra resync. */
  private onReconnectAnswer(): void {
    this.resyncsInFlight = 0;
    this.resyncAskedAt = -Infinity;
    this.resyncAnsweredAt = this.timers.now();
    if (this.linkStatus !== 'connected') this.setLink('connected');
  }

  /**
   * A state that will not be delivered (older than ours, or replaced while closing a gap):
   * its echoed replies still answer our intents — refusals now, acceptances with the next batch.
   */
  private settleUndelivered(raw: WireGameState): void {
    if (!Array.isArray(raw.replies) && requestIdOf(raw.replyTo) === null) return;
    this.echoSeen = true;
    const replies: unknown[] = Array.isArray(raw.replies) ? raw.replies : [{ requestId: raw.replyTo, ok: true }];
    for (const reply of replies) {
      if (typeof reply !== 'object' || reply === null) continue;
      const r = reply as { requestId?: unknown; ok?: unknown; code?: unknown; text?: unknown };
      const id = requestIdOf(r.requestId);
      const pending = id === null ? undefined : this.takePending(id);
      if (!pending) continue;
      if (r.ok !== false) {
        this.acceptedCarry.push(pending.intentId);
        continue;
      }
      const text = typeof r.text === 'string' && r.text.trim() ? r.text.trim() : null;
      const code = rejectionCodeOf(typeof r.code === 'string' ? r.code : null) ?? (text ? classifyServerText(null, text).code : null) ?? 'invalid';
      this.counters.rejections += 1;
      this.emit(rejectedMessage(code, text ? classifyServerText(code, text).message : REJECTION_MESSAGES[code], pending.intentId));
    }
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
      for (const skipped of held.slice(0, -1)) this.settleUndelivered(skipped);
      const newest = held[held.length - 1];
      const read = readGameState(newest, { lastSeq: this.seq, reconnect: false, context: this.context });
      if (read.kind !== 'late') this.apply(newest, read, 'live');
      else this.settleUndelivered(newest);
      return;
    }
    for (const state of held) {
      if (this.closed) return;
      const read = readGameState(state, { lastSeq: this.seq, reconnect: false, context: this.context });
      // Covered by the answer that closed the gap: nothing new to deliver.
      if (read.kind === 'late' || (read.kind === 'unchanged' && !read.notification && !state.replies && state.replyTo === undefined)) {
        this.settleUndelivered(state);
        continue;
      }
      this.apply(state, read, 'live');
    }
  }

  private endGap(): void {
    if (!this.gap) return;
    if (this.gap.timer !== null) this.timers.clearTimeout(this.gap.timer);
    this.gap = null;
  }

  private askResync(): void {
    const now = this.timers.now();
    // An earlier resync that was never answered is given up: count only the new one.
    if (this.resyncsInFlight > 0 && now - this.resyncAskedAt >= RESYNC_STALE_MS) this.resyncsInFlight = 0;
    this.resyncAskedAt = now;
    this.resyncBase = this.seq;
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
    this.emit(rejectedMessage('timeout', null, intentId));
    this.requestResync();
  }

  private reject(intentId: string, code: RejectionReason): void {
    this.emit(rejectedMessage(code, null, intentId));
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
