import { diffSnapshots } from '../../domain/compare';
import type { GameEvent } from '../../domain/events';
import { applyEvent, applyEvents } from '../../domain/reducer';
import type { GameSnapshot } from '../../domain/snapshot';
import { effectTiming as registryEffectTiming } from '../../vfx/registry';
import type { EffectTiming } from '../../vfx/types';
import { cue, type Cue, type CueMeta } from '../cues';
import { planNextBeat, type BeatRule, type PlannedBeat } from './planner';
import { DEFAULT_POLICY, playbackRate, type PlaybackPolicy } from './policy';

export interface DirectorStatus {
  /** Events received but not started yet. */
  queued: number;
  /** Beats currently playing (they may overlap). */
  activeBeats: number;
  /** Anything queued or playing. */
  busy: boolean;
  /** Player actions must wait (a blocking beat is holding the timeline, or events are queued). */
  inputLocked: boolean;
  /** Current playback rate (1 = normal). */
  rate: number;
  presentedSeq: number;
  authoritativeSeq: number;
}

export interface DesyncInfo {
  reason: 'gap' | 'mismatch';
  diffs: string[];
}

export interface DirectorOptions {
  /** Presentation rules in priority order (see src/match/presenters). */
  rules: readonly BeatRule[];
  initial: GameSnapshot;
  /** Presented board changed (called at most once per tick/ingest). */
  onPresented?: (snapshot: GameSnapshot) => void;
  onCue?: (cue: Cue, meta: CueMeta) => void;
  onStatus?: (status: DirectorStatus) => void;
  onDesync?: (info: DesyncInfo) => void;
  onBeatStart?: (beat: { id: number; kind: string; rule: string; events: readonly GameEvent[] }) => void;
  effectTiming?: (id: string) => EffectTiming;
  policy?: Partial<PlaybackPolicy>;
  /** Wall clock in ms (visibility handling); injectable for tests. */
  now?: () => number;
}

interface ActiveBeat {
  id: number;
  planned: PlannedBeat;
  /** Local time in seconds at 1×. */
  t: number;
  nextCommit: number;
  nextCue: number;
}

const EPSILON = 1e-6;
const MAX_LOOP = 10_000;

/**
 * The event director: turns the server's ordered event stream into a paced, readable show
 * while guaranteeing the board ends exactly where the server says.
 *
 * - `authoritative`: the latest server snapshot. Input validation uses this.
 * - `presented`: what the board shows now = authoritative minus the events not yet played.
 *   It advances ONLY by applying events in order (pure reducer), so it can never invent state.
 * - When the queue drains, `presented` is replaced by `authoritative`; a visible difference is
 *   reported as a desync and the scene snaps (`board.resync`).
 *
 * The director is framework-free and time-driven: the render loop calls `tick(dt)`.
 */
export class Director {
  private readonly rules: readonly BeatRule[];
  private readonly policy: PlaybackPolicy;
  private readonly opts: DirectorOptions;
  private readonly now: () => number;
  private readonly timing: (id: string) => EffectTiming;

  private presentedState: GameSnapshot;
  private authoritativeState: GameSnapshot;
  private authoritativeDirty = false;
  private queue: GameEvent[] = [];
  private active: ActiveBeat[] = [];
  private lastIngestedSeq: number;
  private beatCounter = 0;
  private hurry = false;
  private reducedMotion = false;
  private hiddenSince: number | null = null;
  private presentedChanged = false;
  private lastStatus: DirectorStatus | null = null;

  constructor(opts: DirectorOptions) {
    this.opts = opts;
    this.rules = opts.rules;
    this.policy = { ...DEFAULT_POLICY, ...opts.policy };
    this.now = opts.now ?? (() => performance.now());
    this.timing = opts.effectTiming ?? registryEffectTiming;
    this.presentedState = opts.initial;
    this.authoritativeState = opts.initial;
    this.lastIngestedSeq = opts.initial.seq;
  }

  get presented(): GameSnapshot {
    return this.presentedState;
  }

  get authoritative(): GameSnapshot {
    return this.authoritativeState;
  }

  get status(): DirectorStatus {
    const holding = this.active.some((beat) => beat.planned.spec.blocksInput && beat.t < beat.planned.spec.hold - EPSILON);
    return {
      queued: this.queue.length,
      activeBeats: this.active.length,
      busy: this.queue.length > 0 || this.active.length > 0,
      inputLocked: this.queue.length > 0 || holding,
      rate: this.currentRate(),
      presentedSeq: this.presentedState.seq,
      authoritativeSeq: this.authoritativeState.seq,
    };
  }

  /** Start over from a snapshot with no animation (join, reconnect, explicit resync). */
  reset(snapshot: GameSnapshot, reason = 'reset'): void {
    this.queue = [];
    this.active = [];
    this.presentedState = snapshot;
    this.authoritativeState = snapshot;
    this.authoritativeDirty = false;
    this.lastIngestedSeq = snapshot.seq;
    this.emitCue(cue('board.resync', { reason }), 0);
    this.presentedChanged = true;
    this.flush();
  }

  /**
   * Feed one server push: the events since the previous push (ordered by `seq`) and the
   * authoritative snapshot after them. Already-seen events are ignored (reconnect overlap).
   */
  ingest(events: readonly GameEvent[], authoritative: GameSnapshot): void {
    const fresh = events.filter((event) => event.seq > this.lastIngestedSeq).sort((a, b) => a.seq - b.seq);
    this.authoritativeState = authoritative;
    this.authoritativeDirty = true;

    if (fresh.length > 0 && fresh[0].seq !== this.lastIngestedSeq + 1) {
      // Events are missing: replaying the rest would build a wrong board. Jump to the truth.
      this.opts.onDesync?.({ reason: 'gap', diffs: [`expected seq ${this.lastIngestedSeq + 1}, got ${fresh[0].seq}`] });
      this.lastIngestedSeq = Math.max(fresh[fresh.length - 1].seq, authoritative.seq);
      this.skipAll('gap', false);
      return;
    }
    if (fresh.length > 0) {
      this.queue.push(...fresh);
      this.lastIngestedSeq = fresh[fresh.length - 1].seq;
    }
    if (this.queue.length >= this.policy.skipBacklogEvents) {
      this.skipAll('backlog');
      return;
    }
    this.reconcileIfIdle();
    this.flush();
  }

  /** Advance the timeline by `dtSeconds` of (clock-scaled) game time. */
  tick(dtSeconds: number): void {
    const dt = Math.min(Math.max(dtSeconds, 0), this.policy.maxTickSeconds);
    let budget = dt * this.currentRate();
    for (let guard = 0; guard < MAX_LOOP; guard += 1) {
      this.startBeats();
      if (this.active.length === 0) break;
      const step = this.timeToNextBoundary();
      if (step > budget + EPSILON) {
        this.advanceActive(budget);
        break;
      }
      this.advanceActive(step);
      budget -= step;
    }
    this.reconcileIfIdle();
    this.flush();
  }

  /** Apply everything pending at once, without cues (catch-up). */
  skipAll(reason = 'skip', reportMismatch = true): void {
    for (const beat of this.active) {
      for (let i = beat.nextCommit; i < beat.planned.events.length; i += 1) {
        this.presentedState = applyEvent(this.presentedState, beat.planned.events[i]);
      }
    }
    this.active = [];
    this.presentedState = applyEvents(this.presentedState, this.queue);
    this.queue = [];
    this.adoptAuthoritative(reportMismatch);
    this.emitCue(cue('board.resync', { reason }), 0);
    this.presentedChanged = true;
    this.flush();
  }

  /** Player wants it faster (held key / pointer). */
  setHurry(hurry: boolean): void {
    this.hurry = hurry;
    this.flush();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.flush();
  }

  /** Tab visibility. Coming back after a while with work queued skips to the current state. */
  setVisible(visible: boolean): void {
    if (!visible) {
      this.hiddenSince ??= this.now();
      return;
    }
    const since = this.hiddenSince;
    this.hiddenSince = null;
    if (since !== null && this.now() - since >= this.policy.skipAfterHiddenMs && this.status.busy) this.skipAll('hidden');
  }

  // ---------------------------------------------------------------------------

  private currentRate(): number {
    return playbackRate(this.policy, this.queue.length, this.hurry, this.reducedMotion);
  }

  /** Starts beats while no active beat is holding the timeline. */
  private startBeats(): void {
    while (this.queue.length > 0 && this.active.every((beat) => beat.t >= beat.planned.spec.hold - EPSILON)) {
      const planned = planNextBeat(this.queue, this.rules, {
        presented: this.presentedState,
        effectTiming: this.timing,
      });
      this.queue.splice(0, planned.events.length);
      this.beatCounter += 1;
      const beat: ActiveBeat = { id: this.beatCounter, planned, t: 0, nextCommit: 0, nextCue: 0 };
      this.active.push(beat);
      this.opts.onBeatStart?.({ id: beat.id, kind: planned.spec.kind, rule: planned.rule, events: planned.events });
      this.processDue(beat);
      if (beat.t >= planned.spec.duration - EPSILON && beat.nextCommit >= planned.events.length) {
        this.active = this.active.filter((b) => b !== beat);
      }
    }
  }

  private timeToNextBoundary(): number {
    let step = Number.POSITIVE_INFINITY;
    for (const beat of this.active) {
      const { spec } = beat.planned;
      const candidates = [spec.duration, spec.hold];
      if (beat.nextCommit < spec.commitAt.length) candidates.push(spec.commitAt[beat.nextCommit]);
      if (beat.nextCue < spec.cues.length) candidates.push(spec.cues[beat.nextCue].at);
      for (const at of candidates) {
        const delta = at - beat.t;
        if (delta > EPSILON) step = Math.min(step, delta);
      }
    }
    return Number.isFinite(step) ? step : 0;
  }

  private advanceActive(seconds: number): void {
    for (const beat of this.active) {
      beat.t += seconds;
      this.processDue(beat);
    }
    this.active = this.active.filter(
      (beat) => !(beat.t >= beat.planned.spec.duration - EPSILON && beat.nextCommit >= beat.planned.events.length),
    );
  }

  /** Commits due events (in order), then emits due cues. */
  private processDue(beat: ActiveBeat): void {
    const { spec, events } = beat.planned;
    while (beat.nextCommit < events.length && spec.commitAt[beat.nextCommit] <= beat.t + EPSILON) {
      this.presentedState = applyEvent(this.presentedState, events[beat.nextCommit]);
      this.presentedChanged = true;
      beat.nextCommit += 1;
    }
    while (beat.nextCue < spec.cues.length && spec.cues[beat.nextCue].at <= beat.t + EPSILON) {
      this.emitCue(spec.cues[beat.nextCue].cue, beat.id);
      beat.nextCue += 1;
    }
  }

  private reconcileIfIdle(): void {
    if (this.queue.length > 0 || this.active.length > 0 || !this.authoritativeDirty) return;
    this.adoptAuthoritative(true);
  }

  private adoptAuthoritative(reportMismatch: boolean): void {
    const diffs = diffSnapshots(this.presentedState, this.authoritativeState);
    if (diffs.length > 0 && reportMismatch) {
      this.opts.onDesync?.({ reason: 'mismatch', diffs });
      this.emitCue(cue('board.resync', { reason: 'desync' }), 0);
    }
    if (this.presentedState !== this.authoritativeState) {
      this.presentedState = this.authoritativeState;
      this.presentedChanged = true;
    }
    this.authoritativeDirty = false;
  }

  private emitCue(c: Cue, beatId: number): void {
    this.opts.onCue?.(c, { beatId, rate: this.currentRate() });
  }

  private flush(): void {
    if (this.presentedChanged) {
      this.presentedChanged = false;
      this.opts.onPresented?.(this.presentedState);
    }
    const status = this.status;
    const last = this.lastStatus;
    if (
      !last ||
      last.queued !== status.queued ||
      last.activeBeats !== status.activeBeats ||
      last.inputLocked !== status.inputLocked ||
      last.rate !== status.rate ||
      last.presentedSeq !== status.presentedSeq ||
      last.authoritativeSeq !== status.authoritativeSeq
    ) {
      this.lastStatus = status;
      this.opts.onStatus?.(status);
    }
  }
}
