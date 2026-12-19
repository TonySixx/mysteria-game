import { isHiddenCard, type CardFace, type HandCard } from '../../domain/cards';
import { diffSnapshots } from '../../domain/compare';
import { entityKey, type EntityRef } from '../../domain/entities';
import { isRootEvent, type GameEvent } from '../../domain/events';
import { applyEvent } from '../../domain/reducer';
import type { GameSnapshot } from '../../domain/snapshot';
import type { InstanceId } from '../../domain/types';
import type { EffectTiming } from '../../vfx/types';
import { effectLookup, type EffectLookup } from './effectLookup';
import { cue, type Cue, type CueMeta, type CueName, type FinalBlow, type GhostSlot } from '../cues';
import { planNextBeat, type BeatRule, type CauseInfo, type OwnActionHint, type PlanContextBase, type PlannedBeat } from './planner';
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
  /** Events missing (seq gap): waiting for them before playing on. */
  waitingForEvents: boolean;
}

export interface DesyncInfo {
  reason: 'gap' | 'mismatch';
  diffs: string[];
}

export interface BeatInfo {
  id: number;
  kind: string;
  rule: string;
  events: readonly GameEvent[];
  duration: number;
  hold: number;
  accents: readonly string[];
}

export interface DirectorOptions {
  /** Presentation rules in priority order (see src/match/presenters). */
  rules: readonly BeatRule[];
  initial: GameSnapshot;
  /** Presented board changed (called at most once per tick/ingest). */
  onPresented?: (snapshot: GameSnapshot) => void;
  /** Authoritative (latest server) snapshot changed. */
  onAuthoritative?: (snapshot: GameSnapshot) => void;
  onCue?: (cue: Cue, meta: CueMeta) => void;
  onStatus?: (status: DirectorStatus) => void;
  onDesync?: (info: DesyncInfo) => void;
  onBeatStart?: (beat: BeatInfo) => void;
  /** An event was applied to the presented board (combat log, analytics). */
  onCommit?: (event: GameEvent, presented: GameSnapshot) => void;
  /** Events are missing after `lastSeq`: ask the server for them (`connection.requestResync`). */
  onGap?: (lastSeq: number) => void;
  /** The own action the director was told to expect has been shown (or dropped). */
  onExpectationMet?: (hint: OwnActionHint) => void;
  /**
   * Effect timings and per-card effect ids from the VFX layer. Injected (`match/react` builds it
   * from the VFX registry) so the director runs in plain Node; missing parts use fixed defaults.
   */
  effects?: Partial<EffectLookup>;
  /** Shorthand for `effects.timing` (kept for existing callers). */
  effectTiming?: (id: string) => EffectTiming;
  policy?: Partial<PlaybackPolicy>;
  /** Wall clock in ms (visibility handling, gap timeout); injectable for tests. */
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
export { DEFAULT_EFFECT_TIMING } from './effectLookup';
/** Cues reduced motion drops (they move the camera or bend time). */
const MOTION_CUES: ReadonlySet<CueName> = new Set<CueName>(['camera.shake', 'camera.focus', 'time.hitStop', 'time.slowMotion']);
/** Seconds of 1× time for the rate to follow a backlog change (smooth speed-up / slow-down). */
const RATE_SMOOTHING = 0.25;
/** How long to wait for missing events before snapping to the latest server state. */
export const GAP_TIMEOUT_MS = 3000;

/**
 * The event director: turns the server's ordered event stream into a paced, readable show
 * while guaranteeing the board ends exactly where the server says.
 *
 * - `authoritative`: the latest server snapshot. Input validation uses this.
 * - `presented`: what the board shows now = authoritative minus the events not yet played.
 *   It advances ONLY by applying events in order (pure reducer), so it can never invent state.
 * - When the queue drains, `presented` is replaced by `authoritative`; a visible difference is
 *   reported as a desync and the scene snaps (`board.resync`).
 * - Beats are planned by presentation rules (src/match/presenters) with a plan context: causes
 *   still open in the current action, every card face seen, and the player's own pending action.
 *
 * The director is framework-free and time-driven: something calls `tick(dt)` every frame.
 */
/** A join intro longer than this is cut to its last action, or dropped (review L8). */
export const MAX_INTRO_EVENTS = 24;

/** The part of a join intro worth animating: all of a short one, else at most the last action. */
export function introToShow(intro: readonly GameEvent[]): readonly GameEvent[] {
  if (intro.length <= MAX_INTRO_EVENTS) return intro;
  let start = intro.length - 1;
  while (start > 0 && !isRootEvent(intro[start])) start -= 1;
  const last = intro.slice(start);
  return last.length <= MAX_INTRO_EVENTS ? last : [];
}

export class Director {
  private readonly rules: readonly BeatRule[];
  private readonly policy: PlaybackPolicy;
  private readonly opts: DirectorOptions;
  private readonly now: () => number;
  private readonly effects: EffectLookup;

  private presentedState: GameSnapshot;
  private authoritativeState: GameSnapshot;
  private authoritativeDirty = false;
  private queue: GameEvent[] = [];
  private active: ActiveBeat[] = [];
  /** Cosmetic beats (intro) played before the queue; they commit nothing. */
  private cosmetic: PlannedBeat[] = [];
  private lastIngestedSeq: number;
  private beatCounter = 0;
  private hurry = false;
  private reducedMotion = false;
  private hiddenSince: number | null = null;
  private presentedChanged = false;
  private lastStatus: DirectorStatus | null = null;
  private rate = 1;

  private causes = new Map<string, CauseInfo>();
  private faces = new Map<InstanceId, CardFace>();
  private expect: OwnActionHint | null = null;
  private finalBlowInfo: FinalBlow | null = null;
  /** Newer events held back while older ones are missing. */
  private gapHold: { events: GameEvent[]; authoritative: GameSnapshot; since: number } | null = null;
  /** Last slot of every unit that left the presented board (`meta.ghosts`, cue rule 3). */
  private lastSlots = new Map<InstanceId, GhostSlot>();

  constructor(opts: DirectorOptions) {
    this.opts = opts;
    this.rules = opts.rules;
    this.policy = { ...DEFAULT_POLICY, ...opts.policy };
    this.now = opts.now ?? (() => performance.now());
    this.effects = effectLookup({ ...opts.effects, ...(opts.effectTiming ? { timing: opts.effectTiming } : {}) });
    this.presentedState = opts.initial;
    this.authoritativeState = opts.initial;
    this.lastIngestedSeq = opts.initial.seq;
    this.indexSnapshot(opts.initial);
  }

  get presented(): GameSnapshot {
    return this.presentedState;
  }

  get authoritative(): GameSnapshot {
    return this.authoritativeState;
  }

  /** What dealt the last lethal blow to a hero (B15), once it has been shown. */
  get finalBlow(): FinalBlow | null {
    return this.finalBlowInfo;
  }

  /** Any card face seen in this game, by instance id. */
  cardFace(id: InstanceId | null | undefined): CardFace | undefined {
    return id ? this.faces.get(id) : undefined;
  }

  get status(): DirectorStatus {
    const holding = this.active.some((beat) => beat.planned.spec.blocksInput && beat.t < beat.planned.spec.hold - EPSILON);
    const queued = this.queue.length + this.cosmetic.length;
    return {
      queued,
      activeBeats: this.active.length,
      busy: queued > 0 || this.active.length > 0,
      inputLocked: queued > 0 || holding || this.gapHold !== null,
      rate: this.rate,
      presentedSeq: this.presentedState.seq,
      authoritativeSeq: this.authoritativeState.seq,
      waitingForEvents: this.gapHold !== null,
    };
  }

  /**
   * Start over from a snapshot with no animation (join, reconnect, explicit resync). `intro`:
   * events already reflected in the snapshot that may be played as a cosmetic intro (game start).
   */
  reset(snapshot: GameSnapshot, reason = 'reset', intro: readonly GameEvent[] = []): void {
    this.queue = [];
    this.active = [];
    this.cosmetic = [];
    this.gapHold = null;
    this.causes.clear();
    this.presentedState = snapshot;
    this.authoritativeState = snapshot;
    this.authoritativeDirty = false;
    this.lastIngestedSeq = snapshot.seq;
    this.finalBlowInfo = null;
    this.lastSlots.clear();
    this.clearExpectation();
    this.indexSnapshot(snapshot);
    for (const e of intro) this.indexEvent(e);
    this.emitCue(cue('board.resync', { reason }), 0);
    this.presentedChanged = true;
    this.opts.onAuthoritative?.(snapshot);
    const shown = introToShow(intro);
    if (shown.length > 0) this.planCosmetic(shown);
    this.flush();
  }

  /**
   * Feed one server push: the events since the previous push (ordered by `seq`) and the
   * authoritative snapshot after them. Already-seen events are ignored (reconnect overlap).
   * Missing events are asked for (`onGap`) and the newer ones wait for them (B2).
   */
  ingest(events: readonly GameEvent[], authoritative: GameSnapshot): void {
    let incoming = events;
    // An older snapshot (a re-delivered or reordered push, a stale empty batch) never moves the
    // board back in time (review H1). An EQUAL seq is the same game state: the later copy wins,
    // as it may carry fresher hints (a refusal's answer).
    let latest = authoritative.seq < this.authoritativeState.seq ? this.authoritativeState : authoritative;
    if (this.gapHold) {
      // Merge with what was held back; keep the newest snapshot.
      incoming = [...this.gapHold.events, ...events];
      if (this.gapHold.authoritative.seq > latest.seq) latest = this.gapHold.authoritative;
    }
    const bySeq = new Map<number, GameEvent>();
    for (const e of incoming) if (e.seq > this.lastIngestedSeq) bySeq.set(e.seq, e);
    const fresh = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
    const head = fresh.length > 0 ? fresh[fresh.length - 1].seq : this.lastIngestedSeq;

    // Missing events: the first fresh one does not follow, or the snapshot is newer than every
    // event we have (a lost push followed by an empty batch, review M2).
    if ((fresh.length > 0 && fresh[0].seq !== this.lastIngestedSeq + 1) || latest.seq > head) {
      const first = this.gapHold === null;
      this.gapHold = { events: fresh, authoritative: latest, since: this.gapHold?.since ?? this.now() };
      if (first) this.opts.onGap?.(this.lastIngestedSeq);
      this.flush();
      return;
    }
    this.gapHold = null;
    for (const e of fresh) this.indexEvent(e);
    this.setAuthoritative(latest);
    if (fresh.length > 0) {
      this.queue.push(...fresh);
      this.lastIngestedSeq = fresh[fresh.length - 1].seq;
    }
    if (this.queue.length >= this.policy.skipBacklogEvents) {
      this.skipAll('backlog');
      return;
    }
    const target = this.targetRate();
    if (target > this.rate) this.rate = target;
    this.reconcileIfIdle();
    this.flush();
  }

  /** Tell the director which own action the next events confirm (skips its reveal/flight). */
  expectOwnAction(hint: OwnActionHint | null): void {
    this.expect = hint;
  }

  /** Advance the timeline by `dtSeconds` of (clock-scaled) game time. */
  tick(dtSeconds: number): void {
    this.checkGapTimeout();
    const dt = Number.isFinite(dtSeconds) ? Math.min(Math.max(dtSeconds, 0), this.policy.maxTickSeconds) : 0;
    this.updateRate(dt);
    let budget = dt * this.rate;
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
      for (let i = beat.nextCommit; i < beat.planned.events.length; i += 1) this.commit(beat.planned.events[i]);
    }
    this.active = [];
    this.cosmetic = [];
    for (const e of this.queue) this.commit(e);
    this.queue = [];
    this.dropCauses(reason);
    this.clearExpectation();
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

  /**
   * Actions waiting for their beats (see `PlaybackPolicy.backlog`); the beat playing is not
   * counted. Only root events count: one long chain never speeds itself up (review L4); a huge
   * one is skipped by `skipBacklogEvents`.
   */
  private backlog(): number {
    if (this.queue.length === 0) return 0;
    let roots = isRootEvent(this.queue[0]) ? 0 : 1;
    for (const e of this.queue) if (isRootEvent(e)) roots += 1;
    return roots;
  }

  private targetRate(): number {
    return playbackRate(this.policy, this.backlog(), this.hurry, this.reducedMotion);
  }

  private updateRate(dt: number): void {
    const target = this.targetRate();
    // Hurry and big backlogs speed up at once; slowing down is smooth.
    if (target >= this.rate || dt <= 0) this.rate = target;
    else this.rate += (target - this.rate) * (1 - Math.exp(-dt / RATE_SMOOTHING));
    if (Math.abs(this.rate - target) < 0.01) this.rate = target;
  }

  private planContext(): PlanContextBase {
    return {
      presented: this.presentedState,
      effects: this.effects,
      cause: (entity) => {
        if (entity === null) return undefined;
        return this.causes.get(typeof entity === 'string' ? entity : entityKey(entity));
      },
      openCauses: [...this.causes.values()],
      card: (id) => this.cardFace(id),
      expect: this.expect,
      finalBlow: this.finalBlowInfo,
    };
  }

  private planCosmetic(intro: readonly GameEvent[]): void {
    let rest = [...intro];
    let guard = 0;
    while (rest.length > 0 && guard < 100) {
      guard += 1;
      const planned = planNextBeat(rest, this.rules, this.planContext());
      rest = rest.slice(planned.events.length);
      // Already reflected in the snapshot: keep the cues, commit nothing.
      this.cosmetic.push({ ...planned, events: [], spec: { ...planned.spec, commitAt: [] } });
    }
  }

  /** Starts beats while no active beat is holding the timeline. */
  private startBeats(): void {
    while ((this.queue.length > 0 || this.cosmetic.length > 0) && this.active.every((beat) => beat.t >= beat.planned.spec.hold - EPSILON)) {
      let planned: PlannedBeat;
      if (this.cosmetic.length > 0) {
        planned = this.cosmetic.shift() as PlannedBeat;
      } else {
        if (isRootEvent(this.queue[0])) this.dropCauses('interrupted');
        planned = planNextBeat(this.queue, this.rules, this.planContext());
        this.queue.splice(0, planned.events.length);
        for (const key of planned.spec.closes) this.causes.delete(key);
        for (const c of planned.spec.opens) this.causes.set(c.key, c);
        if (planned.spec.claimsOwnAction && this.expect) {
          const met = this.expect;
          this.expect = null;
          this.opts.onExpectationMet?.(met);
        }
      }
      this.beatCounter += 1;
      const beat: ActiveBeat = { id: this.beatCounter, planned, t: 0, nextCommit: 0, nextCue: 0 };
      this.active.push(beat);
      const { spec } = planned;
      this.opts.onBeatStart?.({ id: beat.id, kind: spec.kind, rule: planned.rule, events: planned.events, duration: spec.duration, hold: spec.hold, accents: spec.accents });
      this.processDue(beat);
      if (beat.t >= spec.duration - EPSILON && beat.nextCommit >= planned.events.length && beat.nextCue >= spec.cues.length) {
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
    this.active = this.active.filter((beat) => !(beat.t >= beat.planned.spec.duration - EPSILON && beat.nextCommit >= beat.planned.events.length && beat.nextCue >= beat.planned.spec.cues.length));
  }

  /** Commits due events (in order), then emits due cues. */
  private processDue(beat: ActiveBeat): void {
    const { spec, events } = beat.planned;
    while (beat.nextCommit < events.length && spec.commitAt[beat.nextCommit] <= beat.t + EPSILON) {
      this.commit(events[beat.nextCommit]);
      beat.nextCommit += 1;
    }
    while (beat.nextCue < spec.cues.length && spec.cues[beat.nextCue].at <= beat.t + EPSILON) {
      this.emitCue(spec.cues[beat.nextCue].cue, beat.id);
      beat.nextCue += 1;
    }
  }

  private commit(event: GameEvent): void {
    const before = this.presentedState;
    this.presentedState = applyEvent(this.presentedState, event);
    this.rememberLeavers(before, this.presentedState);
    this.presentedChanged = true;
    if (event.type === 'damage' && event.lethal && event.target.kind === 'hero') this.finalBlowInfo = this.describeFinalBlow(event, before);
    this.opts.onCommit?.(event, this.presentedState);
  }

  private describeFinalBlow(event: Extract<GameEvent, { type: 'damage' }>, before: GameSnapshot): FinalBlow {
    const source: EntityRef | null = event.source;
    const card = source && source.kind !== 'hero' ? (this.cardFace(source.id) ?? null) : null;
    const abilityName = source?.kind === 'hero' ? before.players[source.side].hero.ability.name : null;
    return { target: event.target.side, source, card, abilityName, amount: event.amount, cause: event.cause ?? null };
  }

  private setAuthoritative(snapshot: GameSnapshot): void {
    this.authoritativeDirty = true;
    if (snapshot === this.authoritativeState) return;
    this.authoritativeState = snapshot;
    this.indexSnapshot(snapshot);
    this.opts.onAuthoritative?.(snapshot);
  }

  private checkGapTimeout(): void {
    if (!this.gapHold || this.now() - this.gapHold.since < GAP_TIMEOUT_MS) return;
    // The missing events never came: jump to the newest state the server sent.
    const hold = this.gapHold;
    this.gapHold = null;
    this.opts.onDesync?.({ reason: 'gap', diffs: [`missing events after seq ${this.lastIngestedSeq}`] });
    const last = hold.events[hold.events.length - 1];
    this.lastIngestedSeq = Math.max(last ? last.seq : 0, hold.authoritative.seq);
    for (const e of hold.events) this.indexEvent(e);
    this.setAuthoritative(hold.authoritative);
    this.skipAll('gap', false);
  }

  private reconcileIfIdle(): void {
    if (this.queue.length > 0 || this.active.length > 0 || this.cosmetic.length > 0 || !this.authoritativeDirty || this.gapHold) return;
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
    // Causes stay open until the next root event: an attack wound up in one push resumes when its
    // hits arrive in the next.
  }

  /**
   * Closes every open cause. An attack whose wind-up is still held (its hits never came: the
   * attacker died to the secret, the action was cut) gets its settle cue, so no unit is left in
   * the wind-up pose (review M3).
   */
  private dropCauses(reason: string): void {
    for (const c of this.causes.values()) {
      if (c.kind === 'attack' && c.attackPending && c.entity.kind === 'unit') this.emitCue(cue('unit.attackCancel', { attacker: c.entity, reason }), 0);
    }
    this.causes.clear();
  }

  private clearExpectation(): void {
    if (!this.expect) return;
    const met = this.expect;
    this.expect = null;
    this.opts.onExpectationMet?.(met);
  }

  private emitCue(c: Cue, beatId: number): void {
    if (this.reducedMotion && MOTION_CUES.has(c.name)) return;
    const ghosts = this.ghostsOf(c);
    this.opts.onCue?.(c, { beatId, rate: this.rate, reducedMotion: this.reducedMotion, catchUp: this.rate >= 2, ...(ghosts ? { ghosts } : {}) });
  }

  /** Last slots of the units that left the presented board with this commit (cue rule 3). */
  private rememberLeavers(before: GameSnapshot, after: GameSnapshot): void {
    for (const side of ['self', 'opponent'] as const) {
      const row = before.players[side].board;
      const next = after.players[side].board;
      if (row === next) continue;
      const stay = new Set(next.map((u) => u.instanceId));
      row.forEach((u, index) => {
        if (!stay.has(u.instanceId)) this.lastSlots.set(u.instanceId, { side, index, count: row.length });
      });
    }
    if (this.lastSlots.size > 256) this.lastSlots.delete(this.lastSlots.keys().next().value as InstanceId);
  }

  /** `meta.ghosts` for the units a cue names that are not on the presented board. */
  private ghostsOf(c: Cue): Record<InstanceId, GhostSlot> | undefined {
    let out: Record<InstanceId, GhostSlot> | undefined;
    const visit = (v: unknown, depth: number) => {
      if (v === null || typeof v !== 'object' || depth > 2) return;
      if (Array.isArray(v)) {
        for (const x of v) visit(x, depth + 1);
        return;
      }
      const ref = v as { kind?: unknown; side?: unknown; id?: unknown };
      if (ref.kind === 'unit' && (ref.side === 'self' || ref.side === 'opponent') && typeof ref.id === 'string') {
        const id = ref.id;
        if (this.presentedState.players[ref.side].board.some((u) => u.instanceId === id)) return;
        const slot = this.lastSlots.get(id);
        if (slot) (out ??= {})[id] = slot;
        return;
      }
      if (depth === 0) for (const x of Object.values(v)) visit(x, depth + 1);
    };
    visit(c.params, 0);
    return out;
  }

  // ── card faces ─────────────────────────────────────────────────────────────

  private remember(card: HandCard | CardFace | null | undefined): void {
    if (!card || isHiddenCard(card) || card.instanceId === null) return;
    this.faces.set(card.instanceId, card);
  }

  private indexSnapshot(s: GameSnapshot): void {
    for (const side of ['self', 'opponent'] as const) {
      const p = s.players[side];
      for (const c of p.hand) this.remember(c);
      for (const u of p.board) this.faces.set(u.instanceId, { ...u.card, instanceId: u.instanceId });
      for (const sec of p.secrets) this.remember(sec.card);
    }
  }

  private indexEvent(e: GameEvent): void {
    switch (e.type) {
      case 'cardDrawn':
      case 'cardBurned':
      case 'cardAddedToHand':
      case 'cardDiscarded':
      case 'cardRemovedFromHand':
      case 'cardStolen':
      case 'cardPlayed':
        this.remember(e.card);
        break;
      case 'unitReturnedToHand':
        this.remember(e.card);
        break;
      case 'cardTransformed':
        this.remember(e.from);
        this.remember(e.to);
        break;
      case 'handRedrawn':
        for (const c of e.drawn) this.remember(c);
        break;
      case 'cardsShuffledIntoDeck':
        for (const c of e.cards) this.remember(c);
        break;
      case 'spellCast':
      case 'unitDied':
      case 'unitRemoved':
        this.remember(e.card);
        break;
      case 'secretSet':
        this.remember(e.secret);
        break;
      case 'secretTriggered':
        this.remember(e.secret);
        break;
      case 'unitSummoned':
        this.remember(e.unit);
        break;
      case 'unitTransformed':
        this.remember(e.into);
        break;
      default:
        break;
    }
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
      Math.abs(last.rate - status.rate) > 0.05 ||
      last.presentedSeq !== status.presentedSeq ||
      last.authoritativeSeq !== status.authoritativeSeq ||
      last.waitingForEvents !== status.waitingForEvents
    ) {
      this.lastStatus = status;
      this.opts.onStatus?.(status);
    }
  }
}
