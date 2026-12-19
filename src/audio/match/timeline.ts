import type { PlayOptions } from '../types';

/** What the timeline needs from the match clock (`GameClock` satisfies it). */
export interface TimelineClock {
  /** Scaled (game) seconds. */
  readonly time: number;
  /** Current game-time scale (hit-stop ≈ 0.02, slow motion ≈ 0.35, normal 1). */
  readonly scale: number;
  /** Real seconds until `clockSeconds` more game seconds have passed, holds included (`GameClock`). */
  realSecondsUntil?(clockSeconds: number): number;
}

/** What the timeline plays through (`AudioManager` satisfies it). */
export interface TimelineSink {
  play(id: string, opts?: PlayOptions): number | null;
  pickVariant(id: string): number | null;
  syncOf(id: string, variant: number | null): number;
}

/**
 * - `start`: the file starts at `at`.
 * - `sync`: the file's sync point (the transient: impact, slam, shatter) lands at `at`; the
 *   file is pre-rolled by its sync time. A late start skips into the file so the sync point is
 *   still on time.
 */
export type Align = 'start' | 'sync';

export interface TimelineItem {
  id: string;
  /** Clock time (scaled seconds) of the start or of the sync point. */
  at: number;
  align?: Align;
  opts?: PlayOptions;
  /** Free label for cancel/inspection (`travel`, `voice`, `beat:12`…). */
  tag?: string;
  /** Called with the handle when the sound started (null when the mixer refused it). */
  onStart?: (handle: number | null) => void;
}

export type TimelineOutcome = 'started' | 'refused' | 'late' | 'cancelled';

export interface TimelineLogEntry {
  id: string;
  tag?: string;
  /** Clock time the sync point / start was due. */
  due: number;
  /** Clock time the item was handled. */
  at: number;
  /** Real seconds early (+) or late (−) of the sync point relative to `due`, as scheduled. */
  error: number;
  offset: number;
  outcome: TimelineOutcome;
  handle: number | null;
}

/** Real seconds a sync point may still land late before the sound is dropped. */
export const LATE_TOLERANCE = 0.12;
/** Real seconds an item may start early (half a 60 Hz frame) instead of a frame late. */
export const START_LOOKAHEAD = 0.008;
/** Fade-in for sounds started mid-file so the cut does not click. */
const CUT_FADE_MS = 12;

interface Pending extends TimelineItem {
  seq: number;
  variant: number | null;
  /** Real seconds from the file start to the sync point at the requested rate. */
  lead: number;
}

/**
 * Plays sounds at GAME-clock times. Cue durations are in game time, which hit-stop and slow
 * motion stretch; so the timeline converts "how long until the due time" into real seconds on
 * every update (`realSecondsUntil` when the clock offers it, else `remaining / scale`) and
 * starts each sound when its pre-roll (`sync` / rate) is reached. Update it once per frame and
 * right after cues arrive.
 */
export class AudioTimeline {
  private pending: Pending[] = [];
  private seq = 0;
  private readonly history: TimelineLogEntry[] = [];

  constructor(
    private readonly clock: TimelineClock,
    private readonly sink: TimelineSink,
    private readonly logSize = 400,
  ) {}

  /** Real seconds until clock time `t` (negative when past). */
  realUntil(t: number): number {
    const remaining = t - this.clock.time;
    if (remaining <= 0) return remaining;
    if (this.clock.realSecondsUntil) return this.clock.realSecondsUntil(remaining);
    return remaining / Math.max(this.clock.scale, 0.02);
  }

  /**
   * Queues a sound. The variant is picked now so its own sync point is known (death shatters
   * differ per variant). Items due now or already passed are handled on the next `update()`.
   */
  schedule(item: TimelineItem): void {
    const align = item.align ?? 'start';
    const variant = item.opts?.variant ?? this.sink.pickVariant(item.id);
    const rate = item.opts?.rate ?? 1;
    const lead = align === 'sync' ? this.sink.syncOf(item.id, variant) / Math.max(rate, 0.05) : 0;
    this.seq += 1;
    this.pending.push({ ...item, align, variant, lead, seq: this.seq });
  }

  /** Drops queued items (all, or those whose tag matches). */
  cancel(match?: string | ((item: TimelineItem) => boolean)): number {
    const keep: Pending[] = [];
    let dropped = 0;
    for (const item of this.pending) {
      const hit = match === undefined || (typeof match === 'string' ? item.tag === match : match(item));
      if (hit) {
        dropped += 1;
        this.record(item, 'cancelled', 0, null);
      } else keep.push(item);
    }
    this.pending = keep;
    return dropped;
  }

  /** Starts every item whose pre-roll has been reached. */
  update(): void {
    if (this.pending.length === 0) return;
    const ready: Array<{ item: Pending; until: number }> = [];
    const waiting: Pending[] = [];
    for (const item of this.pending) {
      const until = this.realUntil(item.at);
      if (until - item.lead <= START_LOOKAHEAD) ready.push({ item, until });
      else waiting.push(item);
    }
    this.pending = waiting;
    ready.sort((a, b) => a.item.at - b.item.at || a.item.seq - b.item.seq);
    for (const { item, until } of ready) this.start(item, until);
  }

  get size(): number {
    return this.pending.length;
  }

  /** Queued items (dev panel). */
  queued(): readonly TimelineItem[] {
    return this.pending;
  }

  log(): readonly TimelineLogEntry[] {
    return this.history;
  }

  clearLog(): void {
    this.history.length = 0;
  }

  private start(item: Pending, until: number): void {
    // `until` real seconds remain to the sync point; the file needs `lead` seconds to reach it.
    if (until < -LATE_TOLERANCE) {
      this.record(item, 'late', until, null);
      item.onStart?.(null);
      return;
    }
    const skip = Math.min(Math.max(item.lead - until, 0), item.lead);
    const rate = item.opts?.rate ?? 1;
    const offset = (item.opts?.offset ?? 0) + skip * rate;
    const opts: PlayOptions = { ...item.opts, variant: item.variant ?? undefined, offset: offset > 0 ? offset : undefined };
    if (skip > 0.02 && opts.fadeInMs === undefined) opts.fadeInMs = CUT_FADE_MS;
    const handle = this.sink.play(item.id, opts);
    const error = until > item.lead ? until - item.lead : Math.min(until, 0);
    this.record(item, handle === null ? 'refused' : 'started', error, handle, offset);
    item.onStart?.(handle);
  }

  private record(item: Pending, outcome: TimelineOutcome, error: number, handle: number | null, offset = 0): void {
    this.history.push({ id: item.id, tag: item.tag, due: item.at, at: this.clock.time, error, offset, outcome, handle });
    if (this.history.length > this.logSize) this.history.splice(0, this.history.length - this.logSize);
  }
}
