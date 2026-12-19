import { entityKey, heroRef, sameEntity, unitRef, type EntityRef } from '../../domain/entities';
import { eventSource, primaryTarget, type GameEvent, type GameEventOf, type TargetMode } from '../../domain/events';
import type { Element, Keyword, Side } from '../../domain/types';
import type { EffectId } from '../../vfx/types';
import { cue, type Cue, type FxOutcome, type SoundId } from '../cues';
import type { EffectLookup } from '../director/effectLookup';
import type { PlanContext, TimedCue } from '../director/planner';
import { BIG_AOE_DAMAGE, BIG_AOE_TARGETS, HEAVY_HIT, TIMINGS } from './timings';

/**
 * Shared choreography. A rule lays out its lead-in (reveal, cast, wind-up, secret reveal…) and
 * hands the rest of the action to `composeChain`, so a hit, a heal, a death or a draw looks the
 * same whatever caused it and every commit lines up with its cues.
 *
 * A chain is one cause's effects PLUS everything that reacts to them before the next root event
 * (PROTOCOL §5.3): an area spell resolves unit by unit — hit, death, the dead unit's on-death
 * ability and its effects, then the next hit — and all of it plays as ONE beat. Reactions are
 * laid out compactly inside the beat (rune pulse on the reacting unit, a short zap to its
 * targets) so a 4-target area spell with two deathrattles stays well under two seconds.
 */

export const at = (time: number, c: Cue): TimedCue => ({ at: time, cue: c });

export const sfx = (time: number, id: SoundId, where: EntityRef | null = null): TimedCue => at(time, cue('sfx.play', { id, at: where }));

/** What an effect id does to its targets when no event says more (keeps `outcomes` aligned). */
export function defaultOutcome(effectId: EffectId): FxOutcome {
  if (effectId.startsWith('unit.summon')) return 'summon';
  if (effectId === 'unit.death' || effectId === 'hero.defeat') return 'lethal';
  if (effectId === 'unit.transform') return 'transform';
  if (effectId === 'unit.control') return 'control';
  if (effectId === 'unit.bounce') return 'bounce';
  if (effectId === 'keyword.freeze') return 'freeze';
  if (effectId === 'keyword.divineShield.pop') return 'shieldPop';
  if (effectId.startsWith('keyword.')) return 'keyword';
  if (effectId === 'stat.buff') return 'buff';
  if (effectId === 'stat.debuff') return 'debuff';
  if (effectId.startsWith('heal.')) return 'heal';
  if (effectId.startsWith('mana.')) return 'mana';
  if (effectId === 'hero.swap') return 'swap';
  if (effectId.startsWith('impact.') || effectId === 'deck.fatigue') return 'damage';
  return 'none';
}

/**
 * An `fx.effect` cue. `outcomes` (one per target) defaults to the effect's own outcome, so the
 * runtime can always read `outcomes[i]` for `targets[i]`.
 */
export function fx(
  time: number,
  effectId: EffectId,
  source: EntityRef | null,
  targets: EntityRef[],
  element?: Element | null,
  outcomes?: FxOutcome[],
  targetMode?: TargetMode | null,
): TimedCue {
  const aligned = outcomes && outcomes.length === targets.length ? outcomes : targets.map(() => defaultOutcome(effectId));
  return at(
    time,
    cue('fx.effect', {
      effectId,
      source,
      targets,
      ...(element ? { element } : {}),
      outcomes: aligned,
      ...(targetMode ? { targetMode } : {}),
    }),
  );
}

/** Element of a card by name (injected VFX catalog), else `fallback`. */
export function elementOfCard(effects: EffectLookup, name: string | null | undefined, fallback: Element = 'arcane'): Element {
  return (name ? effects.card(name)?.element : undefined) ?? fallback;
}

/** Element of whatever an entity is: a unit's/card's card, a hero's power. */
export function elementOfEntity(ref: EntityRef | null, ctx: Pick<PlanContext, 'card' | 'presented' | 'effects'>): Element | null {
  if (!ref) return null;
  if (ref.kind === 'hero') return ctx.effects.heroPower(ctx.presented.players[ref.side].hero.heroId).element;
  const face = ctx.card(ref.id);
  return face ? elementOfCard(ctx.effects, face.name) : null;
}

const EFFECT_TYPES: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>([
  'damage',
  'heal',
  'divineShieldBroken',
  'keywordGained',
  'keywordLost',
  'statsChanged',
  'manaChanged',
  'overloadScheduled',
  'bonusManaScheduled',
  'cardDrawn',
  'cardBurned',
  'cardAddedToHand',
  'cardDiscarded',
  'cardStolen',
  'cardsShuffledIntoDeck',
  'cardRemovedFromHand',
  'cardTransformed',
  'handRedrawn',
  'unitSummoned',
  'unitTransformed',
  'unitReturnedToHand',
  'controlChanged',
  'heroHealthSwapped',
  'spellCountered',
]);

/** "Something lands somewhere": can be part of a cause's chain. */
export function isEffectEvent(e: GameEvent): boolean {
  return EFFECT_TYPES.has(e.type);
}

export function isDeathEvent(e: GameEvent): e is GameEventOf<'unitDied'> | GameEventOf<'unitRemoved'> {
  return e.type === 'unitDied' || e.type === 'unitRemoved';
}

/** Board effects: they land on a unit or hero and deserve a projectile/impact. */
const BOARD_TYPES: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>([
  'damage',
  'heal',
  'divineShieldBroken',
  'statsChanged',
  'keywordGained',
  'keywordLost',
  'unitTransformed',
  'unitReturnedToHand',
  'controlChanged',
]);

export function isBoardEffect(e: GameEvent): boolean {
  return BOARD_TYPES.has(e.type);
}

/**
 * Unit abilities that REACT to something happening inside an action. They play inside the beat
 * of the action they react to. Other triggers (onPlay battlecries, start/end of turn) start a
 * beat of their own.
 */
export const REACTION_TRIGGERS: ReadonlySet<string> = new Set([
  'onDeath',
  'onUnitDeath',
  'onDamageTaken',
  'onDivineShieldLost',
  'onKill',
  'onCombat',
  'onSpellCast',
  'curse',
]);

/** Source of an effect event for chain membership (`spellCountered` names it `by`). */
export function chainSource(e: GameEvent): EntityRef | null {
  if (e.type === 'spellCountered') return e.by;
  if (e.type === 'attackMissed') return e.attacker;
  return eventSource(e);
}

export interface ChainScope {
  /** Hero ability chains also own the ability's `manaChanged` (reason heroAbility) of this side. */
  heroSide?: Side;
  /** Attack chains: misses of the fighters and the attacker's on-attack ability belong too. */
  attack?: boolean;
}

/**
 * Number of events from `from` that belong to the chain of `outer` (effects of the outer sources,
 * deaths, reaction triggers and their effects), up to the next root event or independent cause.
 */
export function chainLength(queue: readonly GameEvent[], from: number, outer: readonly EntityRef[], scope: ChainScope = {}): number {
  const active = new Set(outer.map(entityKey));
  let n = 0;
  for (let i = from; i < queue.length; i += 1) {
    const e = queue[i];
    if (e.type === 'triggered') {
      const reaction = REACTION_TRIGGERS.has(e.trigger) || (scope.attack === true && e.trigger === 'onAttack' && active.has(entityKey(e.source)));
      if (!reaction) break;
      active.add(entityKey(e.source));
      n += 1;
      continue;
    }
    if (isDeathEvent(e)) {
      n += 1;
      continue;
    }
    if (e.type === 'attackMissed') {
      if (scope.attack === true && active.has(entityKey(e.attacker))) {
        n += 1;
        continue;
      }
      break;
    }
    if (isEffectEvent(e)) {
      const source = chainSource(e);
      if (source && active.has(entityKey(source))) {
        n += 1;
        continue;
      }
      if (e.type === 'manaChanged' && e.reason === 'heroAbility' && scope.heroSide === e.side) {
        n += 1;
        continue;
      }
    }
    break;
  }
  return n;
}

/** Distinct units/heroes the board effects land on, in order of first impact. */
export function uniqueTargets(events: readonly GameEvent[], source: EntityRef | null = null): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const e of events) {
    if (!isBoardEffect(e)) continue;
    if (source && !sameEntity(chainSource(e), source)) continue;
    const target = primaryTarget(e);
    if (target) seen.set(entityKey(target), target);
  }
  return [...seen.values()];
}

const OUTCOME_RANK: Record<FxOutcome, number> = {
  lethal: 9,
  damage: 8,
  shieldPop: 7,
  transform: 6,
  control: 6,
  bounce: 6,
  freeze: 5,
  heal: 4,
  buff: 3,
  debuff: 3,
  keyword: 2,
  summon: 2,
  swap: 2,
  counter: 2,
  draw: 1,
  mana: 1,
  none: 0,
};

function outcomeOf(e: GameEvent): FxOutcome {
  switch (e.type) {
    case 'damage':
      return e.lethal ? 'lethal' : 'damage';
    case 'divineShieldBroken':
      return 'shieldPop';
    case 'heal':
      return 'heal';
    case 'statsChanged':
      return e.attackDelta + e.healthDelta >= 0 ? 'buff' : 'debuff';
    case 'keywordGained':
      return e.keyword === 'frozen' ? 'freeze' : 'keyword';
    case 'keywordLost':
      return 'keyword';
    case 'unitTransformed':
      return 'transform';
    case 'controlChanged':
      return 'control';
    case 'unitReturnedToHand':
      return 'bounce';
    default:
      return 'none';
  }
}

/** Most telling outcome per target (for `fx.effect.outcomes`), from events of `source` only. */
export function outcomesFor(targets: readonly EntityRef[], events: readonly GameEvent[], source: EntityRef | null): FxOutcome[] {
  return targets.map((target) => {
    let best: FxOutcome = 'none';
    for (const e of events) {
      if (source && !sameEntity(chainSource(e), source)) continue;
      if (!sameEntity(primaryTarget(e), target)) continue;
      const o = outcomeOf(e);
      if (OUTCOME_RANK[o] > OUTCOME_RANK[best]) best = o;
    }
    return best;
  });
}

/** together: all at once (combat hits); area: a quick ripple; sequential: one by one; calm: relaxed. */
export type Spacing = 'together' | 'area' | 'sequential' | 'calm';

/** One by one when a target is hit twice by the same source (Magic Arrows), else a ripple. */
export function spacingFor(events: readonly GameEvent[], source: EntityRef | null): Spacing {
  const keys: string[] = [];
  for (const e of events) {
    if (e.type !== 'damage' && e.type !== 'divineShieldBroken' && e.type !== 'heal') continue;
    if (source && !sameEntity(chainSource(e), source)) continue;
    keys.push(entityKey(e.type === 'divineShieldBroken' ? e.unit : e.target));
  }
  return new Set(keys).size < keys.length ? 'sequential' : 'area';
}

export interface ChainOptions {
  /** Time of the first impact of the outer cause. */
  start: number;
  /** Where reactions before the first outer impact start (default `start`; attacks: the wind-up). */
  origin?: number;
  /** Entities whose effects are "the outer cause" (spell card, hero, secret, unit, both fighters). */
  outer: readonly EntityRef[];
  /** Sourceless effects (turn-start draws, resets) count as the outer cause too. */
  outerSourceless?: boolean;
  spacing: Spacing;
  element: Element | null;
  /** Targets the launched cast effect already hits at `start` (no extra impact effect then). */
  covered?: ReadonlySet<string>;
  /** One projectile per outer hit, `lead` s before its commit (repeated targets). */
  perHit?: { effectId: EffectId; lead: number; source: EntityRef | null } | null;
  /** Small impact for outer hits the cast did not cover (late hits, continuations). */
  impactEffectId?: EffectId | null;
  /** Hit-stop / shake / lethal accents from the chain's hits (default true). */
  accents?: boolean;
  /** Hero-ability chain: the ability's own mana payment belongs to the outer cause. */
  heroSide?: Side;
  /** A spell's chain: its own killing hit on a unit gets a small accent (hit-stop + light shake). */
  spell?: boolean;
}

export interface Segment {
  commitAt: number[];
  cues: TimedCue[];
  /** Time of the last commit (`start` when empty). */
  lastCommit: number;
  /** When the chain's visuals are over. */
  end: number;
  damageTargets: number;
  totalDamage: number;
  maxHit: number;
  lethalHero: { side: Side; at: number } | null;
  deaths: number;
  reactions: number;
}

export type SegmentContext = Pick<PlanContext, 'card' | 'presented' | 'effects'>;

const KEYWORD_EFFECTS: Record<Keyword, { gained: EffectId; lost: EffectId }> = {
  frozen: { gained: 'keyword.freeze', lost: 'keyword.thaw' },
  taunt: { gained: 'keyword.taunt.gain', lost: 'keyword.taunt.lose' },
  divineShield: { gained: 'keyword.divineShield.gain', lost: 'keyword.divineShield.pop' },
};

interface Reaction {
  source: EntityRef;
  element: Element;
  castId: EffectId;
  at: number;
  targetMode: TargetMode | null;
}

/** Lays a chain out on the timeline and produces its cues. Commits are non-decreasing. */
export function composeChain(events: readonly GameEvent[], opts: ChainOptions, ctx: SegmentContext): Segment {
  const c = TIMINGS.cascade;
  const outerKeys = new Set(opts.outer.map(entityKey));
  const covered = opts.covered ?? new Set<string>();
  const cues: TimedCue[] = [];
  const commitAt: number[] = [];
  const reactions = new Map<string, Reaction>();
  let lastCommit: number | null = null;
  let prev: { e: GameEvent; time: number; outer: boolean } | null = null;
  /** The last outer hit (the ripple continues from it across the deaths it caused). */
  let prevOuter: { e: GameEvent; time: number } | null = null;
  let interrupted = false;
  let end = opts.start;
  const damaged = new Set<string>();
  let totalDamage = 0;
  let maxHit = 0;
  let lethalHero: Segment['lethalHero'] = null;
  let deaths = 0;
  let reactionCount = 0;
  let firstDamageAt: number | null = null;
  let firstSpellKillAt: number | null = null;

  const isOuter = (e: GameEvent) => {
    const source = chainSource(e);
    if (source && outerKeys.has(entityKey(source))) return true;
    if (!source && opts.outerSourceless === true && isEffectEvent(e)) return true;
    return e.type === 'manaChanged' && e.reason === 'heroAbility' && opts.heroSide === e.side;
  };
  const after = (gap: number) => (lastCommit === null ? (opts.origin ?? opts.start) : lastCommit + gap);
  /** Effects that build up before their impact start early (never before the previous commit). */
  const early = (id: EffectId, time: number) => Math.max(lastCommit ?? 0, time - ctx.effects.timing(id).impactAt);

  for (const e of events) {
    let time: number;
    let element = opts.element;
    let impactFx: { id: EffectId; source: EntityRef | null; lead: number; targetMode?: TargetMode | null } | null = null;
    const outer = e.type !== 'triggered' && isOuter(e);
    const reaction = !outer ? reactionFor(e, reactions) : undefined;

    if (e.type === 'triggered') {
      time = after(TIMINGS.trigger.nestedGap);
      const face = ctx.card(e.source.id);
      const el: Element = e.trigger === 'curse' ? 'shadow' : elementOfCard(ctx.effects, face?.name ?? e.name);
      const castId = (face && ctx.effects.card(face.name)?.cast) ?? `projectile.${el}`;
      reactions.set(entityKey(e.source), { source: e.source, element: el, castId, at: time, targetMode: e.targetMode ?? null });
      reactionCount += 1;
      interrupted = true;
      cues.push(at(time, cue('unit.trigger', { unit: e.source, trigger: e.trigger, name: e.name })), fx(time, 'trigger.pulse', null, [e.source], el));
      end = Math.max(end, time + TIMINGS.trigger.pulse + 0.2);
    } else if (isDeathEvent(e)) {
      time = after(prev && isDeathEvent(prev.e) ? TIMINGS.death.gap : TIMINGS.death.afterHit);
    } else if (outer) {
      if (prev === null || lastCommit === null) time = opts.start;
      // A death of an earlier target does not interrupt an area spell (engine order, PROTOCOL
      // §5.3: hit, death, next hit): the ripple goes on, just after the death's commit.
      else if (!interrupted && prevOuter && isDeathEvent(prev.e)) time = Math.max(prevOuter.time + outerGap(prevOuter.e, e, opts.spacing), lastCommit + TIMINGS.death.gap);
      else if (interrupted || !prev.outer) time = Math.max(opts.start, lastCommit + c.resume);
      else time = Math.max(prev.time + outerGap(prev.e, e, opts.spacing), lastCommit);
      if (isBoardEffect(e)) {
        const target = primaryTarget(e) as EntityRef;
        const late = time > opts.start + c.coverWindow;
        if (opts.perHit) impactFx = { id: opts.perHit.effectId, source: opts.perHit.source, lead: opts.perHit.lead };
        else if ((late || !covered.has(entityKey(target))) && opts.impactEffectId) impactFx = { id: opts.impactEffectId, source: null, lead: 0 };
      }
      interrupted = false;
    } else if (reaction) {
      element = reaction.element;
      const target = isBoardEffect(e) ? primaryTarget(e) : null;
      if (target && !sameEntity(target, reaction.source)) {
        const lead = ctx.effects.timing(reaction.castId).impactAt;
        time = Math.max(after(c.nested), reaction.at + Math.max(TIMINGS.trigger.zapMin, lead));
        impactFx = { id: reaction.castId, source: reaction.source, lead, targetMode: reaction.targetMode };
      } else {
        time = Math.max(after(c.nested), reaction.at + TIMINGS.trigger.selfDelay);
      }
    } else {
      time = after(c.nested);
    }

    if (impactFx) {
      const target = primaryTarget(e) as EntityRef;
      cues.push(fx(Math.max(lastCommit ?? 0, time - impactFx.lead), impactFx.id, impactFx.source, [target], element, [outcomeOf(e)], impactFx.targetMode));
    }

    const result = eventCues(e, time, element, covered, ctx, early);
    cues.push(...result.cues);
    const commit = Math.max(result.commit, lastCommit ?? 0);
    commitAt.push(commit);
    lastCommit = commit;
    end = Math.max(end, result.tail);

    switch (e.type) {
      case 'damage':
        damaged.add(entityKey(e.target));
        totalDamage += e.amount;
        maxHit = Math.max(maxHit, e.amount);
        firstDamageAt ??= time;
        if (e.lethal && e.target.kind === 'hero' && !lethalHero) lethalHero = { side: e.target.side, at: time };
        if (e.lethal && e.target.kind === 'unit' && outer && opts.spell === true) firstSpellKillAt ??= time;
        break;
      case 'divineShieldBroken':
        firstDamageAt ??= time;
        break;
      case 'unitDied':
      case 'unitRemoved':
        deaths += 1;
        break;
      default:
        break;
    }
    prev = { e, time, outer };
    if (outer) prevOuter = { e, time };
  }

  const segment: Segment = {
    commitAt,
    cues,
    lastCommit: lastCommit ?? opts.start,
    end,
    damageTargets: damaged.size,
    totalDamage,
    maxHit,
    lethalHero,
    deaths,
    reactions: reactionCount,
  };
  if (opts.accents !== false) segment.cues.push(...accentCues(segment, opts.spacing, firstDamageAt, firstSpellKillAt));
  return segment;
}

function reactionFor(e: GameEvent, reactions: ReadonlyMap<string, Reaction>): Reaction | undefined {
  const source = chainSource(e);
  return source ? reactions.get(entityKey(source)) : undefined;
}

const isStrike = (e: GameEvent): boolean => e.type === 'damage' || e.type === 'heal';

function spacingGap(spacing: Spacing): number {
  const c = TIMINGS.cascade;
  switch (spacing) {
    case 'together':
      return 0;
    case 'area':
      return c.area;
    case 'sequential':
      return c.sequential;
    case 'calm':
      return c.calm;
  }
}

function outerGap(prev: GameEvent, e: GameEvent, spacing: Spacing): number {
  const c = TIMINGS.cascade;
  if (e.type === 'damage' && e.cursed) return TIMINGS.attack.cursedGap;
  if (isBoardEffect(e)) {
    if (isBoardEffect(prev) && sameEntity(primaryTarget(prev), primaryTarget(e))) {
      // A second hit / heal on the same target is its own sub-impact (its own number and flinch,
      // review M1); anything else on it (shield pop, stats, keyword) is a consequence of the hit.
      if (isStrike(prev) && isStrike(e)) return Math.max(spacingGap(spacing), c.sequential);
      return 0;
    }
    return spacingGap(spacing);
  }
  switch (e.type) {
    case 'cardDrawn':
    case 'cardBurned':
      return c.draw;
    case 'unitSummoned':
      return c.summon;
    case 'manaChanged':
    case 'overloadScheduled':
    case 'bonusManaScheduled':
      return c.mana;
    default:
      return c.hand;
  }
}

interface EventLook {
  cues: TimedCue[];
  /** Commit time (normally the impact time; a few events commit at a later moment). */
  commit: number;
  /** When the event's visuals are over. */
  tail: number;
}

/** The cues of one effect/death event whose impact is at `time`. */
export function eventCues(
  e: GameEvent,
  time: number,
  element: Element | null,
  covered: ReadonlySet<string>,
  ctx: SegmentContext,
  early: (id: EffectId, time: number) => number = (id, t) => Math.max(0, t - ctx.effects.timing(id).impactAt),
): EventLook {
  const cues: TimedCue[] = [];
  let commit = time;
  let tail = time + TIMINGS.cascade.tail;
  switch (e.type) {
    case 'damage': {
      const heavy = e.amount >= HEAVY_HIT;
      cues.push(
        at(time, cue('entity.hit', { target: e.target, amount: e.amount, health: e.health, lethal: e.lethal, heavy, source: e.source, element })),
        at(time, cue('number.float', { target: e.target, value: -e.amount, kind: 'damage', ...(e.cause === 'fatigue' ? { variant: 'fatigue' as const } : {}), element })),
      );
      break;
    }
    case 'divineShieldBroken':
      cues.push(at(time, cue('unit.shieldPop', { unit: e.unit, source: e.source })), fx(time, 'keyword.divineShield.pop', null, [e.unit]));
      break;
    case 'heal':
      if (!covered.has(entityKey(e.target))) cues.push(fx(early('heal.generic', time), 'heal.generic', e.source, [e.target], 'holy'));
      cues.push(
        at(time, cue('entity.heal', { target: e.target, amount: e.amount, health: e.health, source: e.source })),
        at(time, cue('number.float', { target: e.target, value: e.amount, kind: 'heal', element })),
      );
      break;
    case 'statsChanged': {
      const up = e.attackDelta + e.healthDelta >= 0;
      const statFx = up ? 'stat.buff' : 'stat.debuff';
      if (!covered.has(entityKey(e.unit))) cues.push(fx(early(statFx, time), statFx, e.source, [e.unit], element));
      cues.push(
        at(
          time,
          cue('unit.stats', {
            unit: e.unit,
            attackDelta: e.attackDelta,
            healthDelta: e.healthDelta,
            attack: e.attack,
            health: e.health,
            maxHealth: e.maxHealth,
            reason: e.reason,
          }),
        ),
      );
      break;
    }
    case 'keywordGained':
    case 'keywordLost': {
      const gained = e.type === 'keywordGained';
      const keywordFx = gained ? KEYWORD_EFFECTS[e.keyword].gained : KEYWORD_EFFECTS[e.keyword].lost;
      cues.push(
        fx(early(keywordFx, time), keywordFx, e.source, [e.unit]),
        at(time, cue('unit.keyword', { unit: e.unit, keyword: e.keyword, gained, refreshed: e.type === 'keywordGained' ? e.refreshed : false })),
      );
      break;
    }
    case 'manaChanged':
      cues.push(at(time, cue('mana.change', { side: e.side, delta: e.delta, reason: e.reason, mana: e.mana, maxMana: e.maxMana })));
      if (e.delta !== 0 && e.reason !== 'cardPlayed' && e.reason !== 'heroAbility') {
        cues.push(at(time, cue('number.float', { target: heroRef(e.side), value: e.delta, kind: 'mana' })));
        if (e.delta > 0) cues.push(fx(time, 'mana.gain', e.source, [heroRef(e.side)], 'arcane'));
      }
      tail = time + TIMINGS.mana.duration;
      break;
    case 'overloadScheduled':
      cues.push(at(time, cue('mana.overload', { side: e.side, amount: e.amount, total: e.total })), fx(time, 'mana.overload', e.source, [heroRef(e.side)], 'arcane'));
      break;
    case 'bonusManaScheduled':
      cues.push(at(time, cue('mana.bonus', { side: e.side, amount: e.amount, total: e.total })));
      break;
    case 'cardDrawn':
      cues.push(at(time, cue('card.draw', { side: e.side, cardId: e.card.instanceId, card: e.card, handIndex: e.handIndex, fromDeck: true, flight: TIMINGS.draw.flight })));
      tail = time + TIMINGS.draw.duration;
      break;
    case 'cardBurned':
      cues.push(at(time, cue('card.burn', { side: e.side, card: e.card, duration: TIMINGS.burn.duration })));
      tail = time + TIMINGS.burn.duration;
      break;
    case 'cardAddedToHand':
      cues.push(at(time, cue('card.toHand', { side: e.side, cardId: e.card.instanceId, card: e.card, handIndex: e.handIndex, reason: e.reason, source: e.source })));
      tail = time + TIMINGS.hand.duration;
      break;
    case 'cardDiscarded':
      cues.push(at(time, cue('card.discard', { side: e.side, card: e.card, source: e.source })));
      tail = time + TIMINGS.hand.duration;
      break;
    case 'cardRemovedFromHand':
      cues.push(at(time, cue('card.expire', { side: e.side, card: e.card })));
      tail = time + TIMINGS.hand.duration;
      break;
    case 'cardTransformed':
      cues.push(at(time, cue('card.transform', { side: e.side, from: e.from, to: e.to, handIndex: e.handIndex })));
      tail = time + TIMINGS.hand.duration;
      break;
    case 'cardStolen':
      cues.push(at(time, cue('card.steal', { from: e.from, to: e.to, card: e.card, handIndex: e.handIndex, burned: e.burned })));
      tail = time + TIMINGS.hand.duration + 0.2;
      break;
    case 'cardsShuffledIntoDeck':
      cues.push(at(time, cue('card.shuffleIntoDeck', { side: e.side, count: e.cards.length, cards: e.cards, source: e.source })));
      tail = time + TIMINGS.hand.duration;
      break;
    case 'handRedrawn': {
      const duration = TIMINGS.redraw.base + TIMINGS.redraw.perCard * (e.returned.length + e.drawn.length);
      cues.push(at(time, cue('hand.redraw', { side: e.side, returned: e.returned.map((card) => card.instanceId), kept: e.kept, drawn: e.drawn, duration })));
      commit = time + TIMINGS.redraw.commitAt;
      tail = time + duration;
      break;
    }
    case 'unitSummoned': {
      if (e.unit.instanceId === null) break;
      const unit = unitRef(e.side, e.unit.instanceId);
      const s = TIMINGS.summon.token;
      cues.push(
        at(
          time,
          cue('unit.summon', {
            unit,
            card: e.unit,
            position: e.position,
            legendary: false,
            tier: 'token',
            rarity: e.unit.rarity,
            reason: e.reason,
            source: e.source,
            fromPending: false,
            slamAt: s.slamAt,
            duration: s.duration,
          }),
        ),
        fx(time, 'unit.summon.token', e.source, [unit], element),
        at(time, cue('ley.pulse', { from: heroRef(e.side), to: unit, reason: 'summon' })),
        at(time + s.slamAt, cue('rune.ignite', { unit, tier: 'token' })),
      );
      tail = time + s.duration;
      break;
    }
    case 'unitTransformed': {
      if (e.into.instanceId === null) break;
      const into = unitRef(e.unit.side, e.into.instanceId);
      cues.push(
        at(time, cue('unit.transform', { unit: e.unit, into: e.into.instanceId, intoCard: e.into, position: e.position, duration: TIMINGS.transform.duration })),
        at(time, cue('rune.collapse', { unit: e.unit, reason: 'transform' })),
        fx(time, 'unit.transform', e.source, [into], element),
        at(time + TIMINGS.transform.igniteAt, cue('rune.ignite', { unit: into, tier: 'token' })),
      );
      tail = time + TIMINGS.transform.duration;
      break;
    }
    case 'unitReturnedToHand':
      cues.push(
        at(time, cue('unit.toHand', { unit: e.unit, side: e.side, card: e.card, handIndex: e.handIndex, duration: TIMINGS.bounce.duration })),
        at(time, cue('rune.collapse', { unit: e.unit, reason: 'bounce' })),
        fx(time, 'unit.bounce', e.source, [e.unit], element),
      );
      tail = time + TIMINGS.bounce.duration;
      break;
    case 'controlChanged':
      cues.push(
        at(
          time,
          cue('unit.controlChange', {
            unit: e.unit,
            from: e.from,
            to: e.to,
            position: e.position,
            temporary: e.temporary,
            reason: e.reason,
            duration: TIMINGS.control.duration,
          }),
        ),
        at(time, cue('rune.collapse', { unit: { ...e.unit, side: e.from }, reason: 'control' })),
        fx(time, 'unit.control', e.source, [e.unit], element),
        at(time + TIMINGS.control.landAt, cue('rune.ignite', { unit: e.unit, tier: 'token' })),
        at(time + TIMINGS.control.landAt, cue('ley.pulse', { from: heroRef(e.to), to: e.unit, reason: 'control' })),
      );
      tail = time + TIMINGS.control.duration;
      break;
    case 'heroHealthSwapped': {
      const swapAt = TIMINGS.swap.swapAt;
      cues.push(
        at(time, cue('hero.healthSwap', { heroes: e.heroes, swapAt })),
        fx(
          time,
          'hero.swap',
          e.source,
          e.heroes.map((h) => heroRef(h.side)),
          'shadow',
        ),
      );
      commit = time + swapAt;
      tail = time + TIMINGS.swap.duration;
      break;
    }
    case 'attackMissed':
      cues.push(
        at(time, cue('unit.miss', { attacker: e.attacker, target: e.target, counterAttack: e.counterAttack })),
        at(time, cue('number.float', { target: e.target, value: 0, kind: 'damage', variant: 'miss' })),
      );
      break;
    case 'spellCountered':
      cues.push(at(time, cue('spell.countered', { side: e.side, cardId: e.cardId, by: e.by })));
      tail = time + TIMINGS.countered.duration;
      break;
    case 'unitDied': {
      const d = TIMINGS.death;
      const custom = ctx.effects.card(e.card.name)?.death;
      cues.push(
        at(time, cue('unit.die', { unit: e.unit, card: e.card, cause: e.cause, crackFor: d.crack, reflowAfter: d.reflow })),
        fx(time, custom ?? 'unit.death', null, [e.unit], elementOfCard(ctx.effects, e.card.name, 'arcane')),
        at(time + d.crack, cue('rune.collapse', { unit: e.unit, reason: 'death' })),
      );
      tail = time + d.tail;
      break;
    }
    case 'unitRemoved':
      cues.push(
        at(time, cue('unit.remove', { unit: e.unit, card: e.card, reason: e.reason, reflowAfter: TIMINGS.death.reflow })),
        at(time, cue('rune.collapse', { unit: e.unit, reason: 'removed' })),
        fx(time, 'unit.banish', null, [e.unit]),
      );
      tail = time + TIMINGS.death.tail;
      break;
    default:
      break;
  }
  return { cues, commit, tail };
}

/** Lethal blow: freeze, slow motion, camera on the falling hero, heavy shake, stinger. */
export function lethalAccent(side: Side, time: number): TimedCue[] {
  const a = TIMINGS.accents.lethal;
  return [
    at(time, cue('time.hitStop', { ms: a.hitStopMs })),
    at(time, cue('time.slowMotion', { ms: a.slowMoMs, scale: a.slowMoScale })),
    at(time, cue('camera.focus', { on: heroRef(side), strength: 'strong', duration: a.focusFor })),
    at(time, cue('camera.shake', { level: 'heavy' })),
    sfx(time, 'stinger.lethal', heroRef(side)),
  ];
}

/** At most one hit-stop per chain: the strongest accent wins (lethal hero, big area, heavy hit, spell kill). */
function accentCues(s: Segment, spacing: Spacing, firstDamageAt: number | null, firstSpellKillAt: number | null): TimedCue[] {
  if (s.lethalHero) return lethalAccent(s.lethalHero.side, s.lethalHero.at);
  if (firstDamageAt === null) return [];
  if (spacing === 'area' && s.damageTargets >= BIG_AOE_TARGETS) {
    return [
      at(firstDamageAt, cue('time.hitStop', { ms: TIMINGS.accents.aoeHitStopMs })),
      at(firstDamageAt, cue('camera.shake', { level: s.totalDamage >= BIG_AOE_DAMAGE ? 'heavy' : 'medium' })),
    ];
  }
  if (s.maxHit >= HEAVY_HIT) {
    return [at(firstDamageAt, cue('time.hitStop', { ms: TIMINGS.accents.heavyHitStopMs })), at(firstDamageAt, cue('camera.shake', { level: 'light' }))];
  }
  if (firstSpellKillAt !== null) {
    return [at(firstSpellKillAt, cue('time.hitStop', { ms: TIMINGS.accents.spellKillHitStopMs })), at(firstSpellKillAt, cue('camera.shake', { level: 'light' }))];
  }
  return [];
}
