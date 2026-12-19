import { log } from '../../core/log';
import type { CardFace } from '../../domain/cards';
import type { EntityRef, TargetRef } from '../../domain/entities';
import type { GameEvent } from '../../domain/events';
import type { GameSnapshot } from '../../domain/snapshot';
import type { Element, InstanceId } from '../../domain/types';
import type { EffectId } from '../../vfx/types';
import type { EffectLookup } from './effectLookup';
import type { Cue, FinalBlow } from '../cues';

/** A cue scheduled inside a beat, `at` seconds after the beat starts (1× speed). */
export interface TimedCue {
  at: number;
  cue: Cue;
}

/**
 * Something whose effects are still arriving (PROTOCOL.md §5.7): a spell, a secret, a hero power,
 * a unit ability, an attack, fatigue. A beat that starts a cause "opens" it; later beats whose
 * events carry the same `source` continue it (e.g. the rest of an area spell after a deathrattle
 * interrupted the hits) without launching its projectile again.
 */
export interface CauseInfo {
  /** `entityKey` of the cause entity (`card:<id>`, `hero:self`, `unit:<id>`), or `attack:<attackerId>`. */
  key: string;
  entity: EntityRef;
  kind: 'spell' | 'secret' | 'heroPower' | 'trigger' | 'attack';
  name: string;
  element: Element;
  /** Cast effect that was launched (null = none). */
  effectId: EffectId | null;
  /** Every entity the cause will touch (from the cause event, PROTOCOL §5.7). */
  targets: EntityRef[];
  /** Attack only: the wind-up is being held (interrupted by a secret) and the strike has not played. */
  attackPending?: { target: TargetRef | null };
}

/** What the local player just sent and is waiting for (lets the confirming beat skip the reveal). */
export type OwnActionHint =
  | { kind: 'playCard'; cardId: InstanceId; position: number | null }
  | { kind: 'attack'; attackerId: InstanceId }
  | { kind: 'heroPower' }
  | { kind: 'endTurn' };

export interface PlanContext {
  /** Board as currently presented (before the events of the beat being planned). */
  presented: GameSnapshot;
  /** Effect timings and per-card effect ids (injected from the VFX layer, ARCHITECTURE §2.1 rule 3). */
  effects: EffectLookup;
  /**
   * Causes opened by earlier beats of the current action, by entity (spell card, secret, hero,
   * unit ability) or by raw key (`attack:<attackerId>` for an attack whose strike is pending).
   */
  cause(entity: EntityRef | string | null): CauseInfo | undefined;
  /** All causes open in the current action, oldest first. */
  openCauses: readonly CauseInfo[];
  /** Any card face seen so far in this game (hand, board, events), by instance id. */
  card(id: InstanceId | null | undefined): CardFace | undefined;
  /** The player's own pending action, if any. */
  expect: OwnActionHint | null;
  /** What dealt the last lethal blow to a hero (set when that damage was committed). */
  finalBlow: FinalBlow | null;
  /** Events after the ones the beat consumes (build only; empty in `match`). */
  lookahead: readonly GameEvent[];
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
  /** Causes this beat starts (registered before the next beat is planned). */
  opens?: readonly CauseInfo[];
  /** Cause keys this beat finishes (e.g. an attack that struck after its wind-up). */
  closes?: readonly string[];
  /** The beat is the confirmation of `ctx.expect` (the director clears the hint). */
  claimsOwnAction?: boolean;
  /** Dramatic accent of the beat, for tests and the dev overlay (`legendary`, `lethal`, `aoe`…). */
  accents?: readonly string[];
}

/** Plan context without the per-beat lookahead (the director provides this part). */
export type PlanContextBase = Omit<PlanContext, 'lookahead'>;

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
  spec: Required<Omit<BeatSpec, 'commitAt' | 'opens' | 'closes' | 'claimsOwnAction' | 'accents'>> & {
    commitAt: number[];
    opens: readonly CauseInfo[];
    closes: readonly string[];
    claimsOwnAction: boolean;
    accents: readonly string[];
  };
}

/** Picks the rule for the head of the queue and normalises its spec. Always consumes ≥ 1 event. */
export function planNextBeat(queue: readonly GameEvent[], rules: readonly BeatRule[], base: PlanContextBase): PlannedBeat {
  if (queue.length === 0) throw new Error('planNextBeat: empty queue');
  const matchCtx: PlanContext = { ...base, lookahead: [] };
  for (const rule of rules) {
    const count = Math.min(rule.match(queue, matchCtx), queue.length);
    if (count > 0) {
      const events = queue.slice(0, count);
      const spec = rule.build(events, { ...base, lookahead: queue.slice(count) });
      return { rule: rule.id, events, spec: normaliseSpec(spec, events.length) };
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
    last = Math.max(last, Math.max(0, Number.isFinite(value) ? value : 0));
    commitAt.push(last);
  }
  const lastCommit = commitAt.length > 0 ? commitAt[commitAt.length - 1] : 0;
  // Non-finite numbers (a malformed effect timing) fall back instead of stalling the timeline (L2).
  const finite = (x: number | undefined, fallback: number) => (x !== undefined && Number.isFinite(x) ? x : fallback);
  if (!Number.isFinite(spec.duration) || (spec.hold !== undefined && !Number.isFinite(spec.hold)) || (spec.cues ?? []).some((c) => !Number.isFinite(c.at))) {
    log.warnOnce('match', `spec:${spec.kind}`, `beat "${spec.kind}" has non-finite timings; clamped`);
  }
  const duration = Math.max(finite(spec.duration, lastCommit), lastCommit);
  const hold = Math.min(Math.max(finite(spec.hold, duration), lastCommit), duration);
  const cues = [...(spec.cues ?? [])].map((c) => ({ at: Math.max(0, finite(c.at, duration)), cue: c.cue })).sort((a, b) => a.at - b.at);
  return {
    kind: spec.kind,
    duration,
    hold,
    commitAt,
    cues,
    blocksInput: spec.blocksInput ?? true,
    opens: spec.opens ?? [],
    closes: spec.closes ?? [],
    claimsOwnAction: spec.claimsOwnAction ?? false,
    accents: spec.accents ?? [],
  };
}
