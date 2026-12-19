import type { Unsubscribe } from '../core/emitter';
import { log } from '../core/log';
import type { GameEvent } from '../domain/events';
import type { EmoteId, Intent } from '../domain/intents';
import type { GameSnapshot } from '../domain/snapshot';
import type { Side } from '../domain/types';
import type { GameConnection, MatchMessage, MatchRewards } from './GameConnection';
import { DEFAULT_TARGET_TABLE, validateIntent, withServerHints, type TargetTable } from './mock/serverRules';
import { REJECTION_MESSAGES, type RejectionCode } from './rejections';

/** One scripted server push. */
export interface ScriptBatch {
  /** Delay before this push, relative to the previous one (ms at 1×). */
  delayMs: number;
  events: GameEvent[];
  /** Authoritative snapshot after the events. */
  snapshot: GameSnapshot;
}

/** A scripted match (built with src/dev/scripts/scriptBuilder or converted from a recording). */
export interface MatchScript {
  id: string;
  title: string;
  description: string;
  initial: GameSnapshot;
  batches: ScriptBatch[];
}

/**
 * How the mock answers one intent (from `respond`):
 *  - `{ reject }`: refused, like the server (`rejected { intentId, code, message }`);
 *  - `{ events, snapshot }`: accepted, with the batch the server would push;
 *  - `'accept'`: accepted without a push (the script carries on);
 *  - `'silent'`: no answer at all (exercise the timeout path);
 *  - `undefined`: the default (validate, when `intents: 'validate'`).
 */
export type MockIntentAnswer = { reject: RejectionCode; message?: string } | { events: GameEvent[]; snapshot: GameSnapshot } | 'accept' | 'silent' | undefined;

export interface MockConnectionOptions {
  /** Multiplies every batch delay (0.5 = twice as fast). */
  delayScale?: number;
  /** Start again from the initial snapshot after the last batch. */
  loop?: boolean;
  /** Pause after the last batch before looping (ms). */
  loopPauseMs?: number;
  /** Timer functions (tests inject fakes). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /**
   * `'record'` (default): intents are only recorded in `sent`. `'validate'`: each one is checked
   * against the current snapshot like the server does (turn, mana, board space, Taunt, frozen,
   * targets…) and a refusal is answered with the same `rejected` message the real connection
   * produces. Local refusals of the real connection (`offline`, `gameOver`) apply in both modes.
   */
  intents?: 'record' | 'validate';
  /** Custom answers per intent (see `MockIntentAnswer`); runs before the validation. */
  respond?: (intent: Intent, snapshot: GameSnapshot) => MockIntentAnswer;
  /** Delay of intent answers (ms). Default 60 (a fast server). */
  answerDelayMs?: number;
  /** Bounce unanswered intents after this long with `rejected { code: 'timeout' }` (off by default). */
  intentTimeoutMs?: number;
  /**
   * Add the server's per-viewer hints (`playable`, `targeting`, `heroPower`) to every snapshot
   * it pushes, like the 2.0 server does. `true` uses the v1 target table
   * (TARGETING-PROPOSAL §2); pass a table to change it.
   */
  serverHints?: boolean | TargetTable;
}

/**
 * Plays a scripted match as if a server sent it: first a `snapshot` (join), then each batch
 * after its delay. Intents are recorded (`sent`); with `intents: 'validate'` they are also
 * answered like the server would (every rejection code of the real connection), and the push
 * helpers produce every other message kind, so screens and the match layer can be built and
 * tested without a server. Domain-level: no wire format involved.
 */
export class MockGameConnection implements GameConnection {
  readonly sent: Intent[] = [];
  private listeners = new Set<(message: MatchMessage) => void>();
  private timer: unknown = null;
  private index = 0;
  private closed = false;
  private paused = false;
  private link: 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed' = 'connected';
  private current: GameSnapshot;
  private answerTimers = new Set<unknown>();
  private readonly table: TargetTable | null;
  private readonly opts: Required<Pick<MockConnectionOptions, 'delayScale' | 'loop' | 'loopPauseMs' | 'intents' | 'answerDelayMs'>> & MockConnectionOptions;

  constructor(
    private readonly script: MatchScript,
    opts: MockConnectionOptions = {},
  ) {
    this.opts = { delayScale: 1, loop: false, loopPauseMs: 2500, intents: 'record', answerDelayMs: 60, ...opts };
    this.table = opts.serverHints === true ? DEFAULT_TARGET_TABLE : opts.serverHints ? opts.serverHints : null;
    this.current = this.hinted(script.initial);
  }

  subscribe(listener: (message: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Sends the join snapshot and starts the batch timer. */
  start(): void {
    this.index = 0;
    this.current = this.hinted(this.script.initial);
    this.emit({ type: 'snapshot', snapshot: this.current, reason: 'join' });
    this.schedule();
  }

  /** Pushes the next batch immediately (step-through debugging). Returns false at the end. */
  step(): boolean {
    this.cancelTimer();
    const pushed = this.pushNext();
    if (!this.paused) this.schedule();
    return pushed;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.cancelTimer();
    else this.schedule();
  }

  get finished(): boolean {
    return this.index >= this.script.batches.length;
  }

  /** The last snapshot pushed (with hints when `serverHints` is on). */
  get snapshot(): GameSnapshot {
    return this.current;
  }

  send(intent: Intent): void {
    if (this.closed) return;
    this.sent.push(intent);
    if (this.current.result && intent.type !== 'chat') return this.answer(intent, { reject: 'gameOver' }, 0);
    if (this.link !== 'connected') return this.answer(intent, { reject: 'offline' }, 0);
    let answer = this.opts.respond?.(intent, this.current);
    if (answer === undefined && this.opts.intents === 'validate') {
      const code = validateIntent(intent, this.current, this.table ?? DEFAULT_TARGET_TABLE);
      answer = code ? { reject: code } : 'accept';
    }
    if (answer === undefined) return;
    this.answer(intent, answer, this.opts.answerDelayMs);
  }

  requestResync(): void {
    this.emit({ type: 'snapshot', snapshot: this.current, reason: 'resync' });
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    for (const handle of this.answerTimers) this.clear(handle);
    this.answerTimers.clear();
    this.listeners.clear();
  }

  // ── push helpers (tests, playground) ──────────────────────────────────────

  /** A server push outside the script (e.g. the answer to an intent). */
  pushBatch(events: GameEvent[], snapshot: GameSnapshot): void {
    this.current = this.hinted(snapshot);
    this.emit({ type: 'batch', events, snapshot: this.current });
  }

  /** A full snapshot (`reconnect` after a drop, `resync` after a gap). */
  pushSnapshot(snapshot: GameSnapshot, reason: 'join' | 'reconnect' | 'resync' = 'resync'): void {
    this.current = this.hinted(snapshot);
    this.emit({ type: 'snapshot', snapshot: this.current, reason });
  }

  /** Our own link (`reconnecting` bounces intents with `offline` until `connected`). */
  setLink(status: 'connected' | 'reconnecting' | 'lost' | 'reconnectFailed'): void {
    if (status === this.link) return;
    this.link = status;
    this.emit({ type: 'connection', status });
  }

  pushOpponent(status: 'disconnected' | 'reconnected' | 'abandoned', secondsLeft?: number): void {
    this.emit({ type: 'opponentConnection', status, ...(secondsLeft !== undefined ? { secondsLeft } : {}) });
  }

  pushChat(sender: string, text: string, own = false): void {
    this.emit({ type: 'chat', sender, text, own, timestamp: Date.now() });
  }

  pushEmote(side: Side, emote: EmoteId): void {
    this.emit({ type: 'emote', side, emote });
  }

  pushNotice(message: string): void {
    this.emit({ type: 'notice', message });
  }

  pushRewards(rewards: MatchRewards): void {
    this.emit({ type: 'rewards', rewards });
  }

  /** A refusal as the server sends it (optionally for an intent). */
  pushRejected(code: RejectionCode, intentId?: string, message = REJECTION_MESSAGES[code]): void {
    this.emit({ type: 'rejected', code, message, ...(intentId ? { intentId } : {}) });
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private answer(intent: Intent, answer: Exclude<MockIntentAnswer, undefined>, delay: number): void {
    const run = () => {
      if (this.closed) return;
      if (answer === 'accept') return;
      if (answer === 'silent') {
        if (this.opts.intentTimeoutMs !== undefined) this.later(() => this.pushRejected('timeout', intent.intentId), this.opts.intentTimeoutMs);
        return;
      }
      if ('reject' in answer) {
        this.pushRejected(answer.reject, intent.intentId, answer.message ?? REJECTION_MESSAGES[answer.reject]);
        return;
      }
      this.pushBatch(answer.events, answer.snapshot);
    };
    // Delay 0: synchronous, like the real connection's local refusals (`offline`, `gameOver`).
    if (delay <= 0) run();
    else this.later(run, delay);
  }

  private later(fn: () => void, ms: number): void {
    const set = this.opts.setTimer ?? ((f: () => void, t: number) => setTimeout(f, t));
    const handle: unknown = set(() => {
      this.answerTimers.delete(handle);
      fn();
    }, ms);
    this.answerTimers.add(handle);
  }

  private hinted(snapshot: GameSnapshot): GameSnapshot {
    return this.table ? withServerHints(snapshot, this.table) : snapshot;
  }

  private pushNext(): boolean {
    const batch = this.script.batches[this.index];
    if (!batch) return false;
    this.index += 1;
    this.current = this.hinted(batch.snapshot);
    this.emit({ type: 'batch', events: batch.events, snapshot: this.current });
    return true;
  }

  private schedule(): void {
    if (this.closed || this.paused || this.timer !== null) return;
    const batch = this.script.batches[this.index];
    const set = this.opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    if (!batch) {
      if (!this.opts.loop) return;
      this.timer = set(() => {
        this.timer = null;
        this.start();
      }, this.opts.loopPauseMs);
      return;
    }
    this.timer = set(() => {
      this.timer = null;
      this.pushNext();
      this.schedule();
    }, batch.delayMs * this.opts.delayScale);
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    this.clear(this.timer);
    this.timer = null;
  }

  private clear(handle: unknown): void {
    const clear = this.opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
    clear(handle);
  }

  private emit(message: MatchMessage): void {
    if (this.closed) return;
    for (const listener of [...this.listeners]) {
      try {
        listener(message);
      } catch (err) {
        log.error('net', 'mock listener failed', err);
      }
    }
  }
}
