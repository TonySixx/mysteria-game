import type { Unsubscribe } from '../core/emitter';
import type { GameEvent } from '../domain/events';
import type { Intent } from '../domain/intents';
import type { GameSnapshot } from '../domain/snapshot';
import type { GameConnection, MatchMessage } from './GameConnection';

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
}

/**
 * Plays a scripted match as if a server sent it: first a `snapshot` (join), then each batch
 * after its delay. Intents are recorded (`sent`) and otherwise ignored, so the playground can
 * exercise input without a server. Domain-level: no wire format involved.
 */
export class MockGameConnection implements GameConnection {
  readonly sent: Intent[] = [];
  private listeners = new Set<(message: MatchMessage) => void>();
  private timer: unknown = null;
  private index = 0;
  private closed = false;
  private paused = false;
  private readonly opts: Required<Omit<MockConnectionOptions, 'setTimer' | 'clearTimer'>> & Pick<MockConnectionOptions, 'setTimer' | 'clearTimer'>;

  constructor(
    private readonly script: MatchScript,
    opts: MockConnectionOptions = {},
  ) {
    this.opts = { delayScale: 1, loop: false, loopPauseMs: 2500, ...opts };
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
    this.emit({ type: 'snapshot', snapshot: this.script.initial, reason: 'join' });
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

  send(intent: Intent): void {
    this.sent.push(intent);
  }

  requestResync(): void {
    const last = this.script.batches[this.index - 1];
    this.emit({ type: 'snapshot', snapshot: last ? last.snapshot : this.script.initial, reason: 'resync' });
  }

  close(): void {
    this.closed = true;
    this.cancelTimer();
    this.listeners.clear();
  }

  private pushNext(): boolean {
    const batch = this.script.batches[this.index];
    if (!batch) return false;
    this.index += 1;
    this.emit({ type: 'batch', events: batch.events, snapshot: batch.snapshot });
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
    const clear = this.opts.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    clear(this.timer);
    this.timer = null;
  }

  private emit(message: MatchMessage): void {
    if (this.closed) return;
    for (const listener of [...this.listeners]) listener(message);
  }
}
