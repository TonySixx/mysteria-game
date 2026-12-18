import type { GameEvent } from '../../domain/events';
import type { GameSnapshot } from '../../domain/snapshot';
import type { EffectTiming } from '../../vfx/types';
import type { Cue } from '../cues';

/** A cue scheduled inside a beat, `at` seconds after the beat starts (1× speed). */
export interface TimedCue {
  at: number;
  cue: Cue;
}

/**
 * What a beat does on the timeline. A beat consumes one or more events from the head of the
 * queue and plays them as one visual moment (an attack, a spell with all its hits, a wave of
 * deaths…). All times are seconds at 1× speed, relative to the beat start.
 */
export interface BeatSpec {
  /** For debugging, tests and analytics (`attack`, `spell`, `deaths`, `draw`…). */
  kind: string;
  /** When the beat is completely over (tails included). */
  duration: number;
  /**
   * When the NEXT beat may start. Shorter than `duration` lets beats overlap (a number fading
   * out while the next card flies). Never earlier than the last commit. Default: `duration`.
   */
  hold?: number;
  /**
   * When each consumed event is applied to the presented snapshot: one number for all events,
   * or one per event (non-decreasing). Default 0. Events are always committed in order.
   */
  commitAt?: number | readonly number[];
  cues?: readonly TimedCue[];
  /** Whether player actions wait for this beat (default true). Cosmetic tails should say false. */
  blocksInput?: boolean;
}

export interface PlanContext {
  /** Board as currently presented (before the events of the beat being planned). */
  presented: GameSnapshot;
  /** Timing of a VFX effect by id (from the VFX registry; pure data). */
  effectTiming(id: string): EffectTiming;
}

/**
 * Presentation rule. Rules are tried in priority order on the head of the queue;
 * the first that matches decides how many events form the next beat.
 */
export interface BeatRule {
  id: string;
  /** Number of events (from index 0) this rule takes as one beat; 0 = does not apply. */
  match(queue: readonly GameEvent[], ctx: PlanContext): number;
  build(events: readonly GameEvent[], ctx: PlanContext): BeatSpec;
}

export interface PlannedBeat {
  rule: string;
  events: GameEvent[];
  spec: Required<Omit<BeatSpec, 'commitAt'>> & { commitAt: number[] };
}

/** Picks the rule for the head of the queue and normalises its spec. Always consumes ≥ 1 event. */
export function planNextBeat(queue: readonly GameEvent[], rules: readonly BeatRule[], ctx: PlanContext): PlannedBeat {
  if (queue.length === 0) throw new Error('planNextBeat: empty queue');
  for (const rule of rules) {
    const count = Math.min(rule.match(queue, ctx), queue.length);
    if (count > 0) {
      const events = queue.slice(0, count);
      return { rule: rule.id, events, spec: normaliseSpec(rule.build(events, ctx), events.length) };
    }
  }
  // No rule: show nothing, apply the event at once.
  const events = queue.slice(0, 1);
  return { rule: 'none', events, spec: normaliseSpec({ kind: 'instant', duration: 0, blocksInput: false }, 1) };
}

export function normaliseSpec(spec: BeatSpec, eventCount: number): PlannedBeat['spec'] {
  const raw = spec.commitAt ?? 0;
  const commitAt: number[] = [];
  let last = 0;
  for (let i = 0; i < eventCount; i += 1) {
    const value = typeof raw === 'number' ? raw : (raw[i] ?? raw[raw.length - 1] ?? 0);
    last = Math.max(last, Math.max(0, value));
    commitAt.push(last);
  }
  const lastCommit = commitAt.length > 0 ? commitAt[commitAt.length - 1] : 0;
  const duration = Math.max(spec.duration, lastCommit);
  const hold = Math.min(Math.max(spec.hold ?? duration, lastCommit), duration);
  const cues = [...(spec.cues ?? [])].sort((a, b) => a.at - b.at);
  return { kind: spec.kind, duration, hold, commitAt, cues, blocksInput: spec.blocksInput ?? true };
}
