import { entityKey, heroRef, sameEntity, type EntityRef, type HeroRef, type UnitRef } from '../../domain/entities';
import { eventSource, primaryTarget, type GameEvent, type GameEventOf } from '../../domain/events';
import type { Element, Keyword, Side } from '../../domain/types';
import { cardEffects, heroPowerEffects } from '../../vfx/catalog/cardEffects';
import type { EffectId } from '../../vfx/types';
import { cue, type Cue, type FxOutcome, type SoundId } from '../cues';
import type { PlanContext, TimedCue } from '../director/planner';
import { BIG_AOE_DAMAGE, BIG_AOE_TARGETS, HEAVY_HIT, TIMINGS } from './timings';

/**
 * Shared choreography helpers. Every rule describes its lead-in (cast, wind-up, reveal…) itself
 * and hands the effect events to `composeSegment`, so a damage, a heal, a death or a draw looks
 * and sounds the same whatever caused it, and commits always line up with their cues.
 */

export const at = (time: number, c: Cue): TimedCue => ({ at: time, cue: c });

export const sfx = (time: number, id: SoundId, where: EntityRef | null = null): TimedCue => at(time, cue('sfx.play', { id, at: where }));

export function fx(time: number, effectId: EffectId, source: EntityRef | null, targets: EntityRef[], element?: Element | null, outcomes?: FxOutcome[]): TimedCue {
  return at(
    time,
    cue('fx.effect', {
      effectId,
      source,
      targets,
      ...(element ? { element } : {}),
      ...(outcomes && outcomes.length === targets.length ? { outcomes } : {}),
    }),
  );
}

/** Element of a card by name (VFX catalog), else `fallback`. */
export function elementOfCard(name: string | null | undefined, fallback: Element = 'arcane'): Element {
  return (name ? cardEffects(name)?.element : undefined) ?? fallback;
}

/** Element of whatever an entity is: a unit's/card's card, a hero's power. */
export function elementOfEntity(ref: EntityRef | null, ctx: Pick<PlanContext, 'card' | 'presented'>): Element | null {
  if (!ref) return null;
  if (ref.kind === 'hero') return heroPowerEffects(ctx.presented.players[ref.side].hero.heroId).element;
  const face = ctx.card(ref.id);
  return face ? elementOfCard(face.name) : null;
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
  'unitSummoned',
  'unitTransformed',
  'unitReturnedToHand',
  'controlChanged',
  'heroHealthSwapped',
  'spellCountered',
]);

/** Hand events that have no source but are effects of their surroundings. */
const SOURCELESS_EFFECT_TYPES: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>(['cardRemovedFromHand', 'cardTransformed', 'handRedrawn']);

/** An event that is "something landing somewhere" and can be part of a cause's segment. */
export function isEffectEvent(e: GameEvent): boolean {
  return EFFECT_TYPES.has(e.type) || SOURCELESS_EFFECT_TYPES.has(e.type);
}

export function isDeathEvent(e: GameEvent): e is GameEventOf<'unitDied'> | GameEventOf<'unitRemoved'> {
  return e.type === 'unitDied' || e.type === 'unitRemoved';
}

const HIT_TYPES: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>(['damage', 'heal', 'divineShieldBroken', 'keywordGained', 'keywordLost', 'statsChanged']);

function isHit(e: GameEvent): boolean {
  return HIT_TYPES.has(e.type);
}

/**
 * Length of the segment starting at `from`: effect events that `belong` to the cause plus the
 * deaths they cause (consequences), up to the first event of another cause (a `triggered`, a
 * new root, a secret…).
 */
export function segmentLength(queue: readonly GameEvent[], from: number, belongs: (e: GameEvent) => boolean): number {
  let n = 0;
  for (let i = from; i < queue.length; i += 1) {
    const e = queue[i];
    if (isDeathEvent(e) || (isEffectEvent(e) && belongs(e))) n += 1;
    else break;
  }
  return n;
}

/** Events whose `source` is exactly `entity`. */
export function fromSource(entity: EntityRef | null): (e: GameEvent) => boolean {
  return (e) => {
    const source = eventSource(e);
    return entity === null ? source === null : sameEntity(source, entity);
  };
}

export function uniqueTargets(events: readonly GameEvent[]): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const e of events) {
    const target = primaryTarget(e);
    if (target) seen.set(entityKey(target), target);
  }
  return [...seen.values()];
}

/** Most telling outcome per target (for `fx.effect.outcomes`). */
export function outcomesFor(targets: readonly EntityRef[], events: readonly GameEvent[]): FxOutcome[] {
  const rank: Record<FxOutcome, number> = {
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
  return targets.map((target) => {
    let best: FxOutcome = 'none';
    for (const e of events) {
      if (!sameEntity(primaryTarget(e), target)) continue;
      const o = outcomeOf(e);
      if (rank[o] > rank[best]) best = o;
    }
    return best;
  });
}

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

/** together: all at once (combat hits); area: a quick ripple; sequential: one by one; calm: relaxed. */
export type Spacing = 'together' | 'area' | 'sequential' | 'calm';

export interface SegmentOptions {
  /** Time of the first commit (the impact). */
  start: number;
  /** How distinct targets are spaced: together (area), one by one (sequential), relaxed (calm). */
  spacing: Spacing;
  element: Element | null;
  /** Targets a launched cast effect already lands on (no extra impact effect for them). */
  covered?: ReadonlySet<string>;
  /** Fire this effect per damage/heal hit, `lead` s before its commit (one projectile per hit). */
  perHit?: { effectId: EffectId; lead: number; source: EntityRef | null } | null;
  /** Light impact for hits on targets nothing else covers (continuations, triggers). */
  impactEffectId?: EffectId | null;
  /** Add hit-stop / shake / lethal accents for the segment's hits (default true). */
  accents?: boolean;
}

export interface Segment {
  commitAt: number[];
  cues: TimedCue[];
  /** Time of the last commit (`start` when empty). */
  lastCommit: number;
  /** When the segment's visuals are over. */
  end: number;
  /** Distinct units/heroes that took damage. */
  damageTargets: number;
  totalDamage: number;
  maxHit: number;
  lethalHero: { side: Side; at: number } | null;
  /** Units that died in the segment. */
  deaths: number;
}

type Kind = 'hit' | 'death' | 'summon' | 'draw' | 'hand' | 'change' | 'mana' | 'swap' | 'other';

function kindOf(e: GameEvent): Kind {
  if (isHit(e)) return 'hit';
  switch (e.type) {
    case 'unitDied':
    case 'unitRemoved':
      return 'death';
    case 'unitSummoned':
      return 'summon';
    case 'cardDrawn':
    case 'cardBurned':
      return 'draw';
    case 'cardAddedToHand':
    case 'cardDiscarded':
    case 'cardStolen':
    case 'cardsShuffledIntoDeck':
    case 'cardRemovedFromHand':
    case 'cardTransformed':
    case 'handRedrawn':
      return 'hand';
    case 'unitTransformed':
    case 'unitReturnedToHand':
    case 'controlChanged':
      return 'change';
    case 'manaChanged':
    case 'overloadScheduled':
    case 'bonusManaScheduled':
      return 'mana';
    case 'heroHealthSwapped':
      return 'swap';
    default:
      return 'other';
  }
}

function gap(prev: { e: GameEvent; kind: Kind } | null, e: GameEvent, kind: Kind, spacing: Spacing): number {
  if (!prev) return 0;
  const c = TIMINGS.cascade;
  switch (kind) {
    case 'death':
      return prev.kind === 'death' ? TIMINGS.death.gap : TIMINGS.death.afterHit;
    case 'hit': {
      if (e.type === 'damage' && e.cursed) return TIMINGS.attack.cursedGap;
      const sameTarget = prev.kind === 'hit' && sameEntity(primaryTarget(prev.e), primaryTarget(e));
      if (sameTarget || spacing === 'together') return 0;
      return spacing === 'area' ? c.area : spacing === 'sequential' ? c.sequential : c.calm;
    }
    case 'summon':
      return c.summon;
    case 'draw':
      return c.draw;
    case 'hand':
      return c.hand;
    case 'change':
      return spacing === 'area' || spacing === 'together' ? c.change : c.sequential;
    case 'mana':
      return c.mana;
    case 'swap':
    case 'other':
      return c.mana;
  }
}

const KEYWORD_SOUNDS: Record<Keyword, { gained: SoundId; lost: SoundId }> = {
  frozen: { gained: 'unit.freeze', lost: 'unit.thaw' },
  taunt: { gained: 'unit.taunt.gain', lost: 'unit.taunt.lose' },
  divineShield: { gained: 'unit.shield.gain', lost: 'unit.shieldPop' },
};

const KEYWORD_EFFECTS: Record<Keyword, { gained: EffectId; lost: EffectId }> = {
  frozen: { gained: 'keyword.freeze', lost: 'keyword.thaw' },
  taunt: { gained: 'keyword.taunt.gain', lost: 'keyword.taunt.lose' },
  divineShield: { gained: 'keyword.divineShield.gain', lost: 'keyword.divineShield.pop' },
};

/** Lays the events out on the timeline and produces their cues. Commits are non-decreasing. */
export type SegmentContext = Pick<PlanContext, 'card' | 'presented' | 'effectTiming'>;

export function composeSegment(events: readonly GameEvent[], opts: SegmentOptions, ctx: SegmentContext): Segment {
  /** Effects that build up before their impact start early so the impact lands on the commit. */
  // (never before the previous commit, so the effect cannot reference a unit that is not there yet)
  let floor = 0;
  const early = (id: EffectId, time: number) => Math.max(floor, time - ctx.effectTiming(id).impactAt);
  const covered = opts.covered ?? new Set<string>();
  const cues: TimedCue[] = [];
  const commitAt: number[] = [];
  let prev: { e: GameEvent; kind: Kind; time: number } | null = null;
  let end = opts.start;
  const damaged = new Set<string>();
  let totalDamage = 0;
  let maxHit = 0;
  let lethalHero: Segment['lethalHero'] = null;
  let deaths = 0;
  let firstDamageAt: number | null = null;

  const impactFor = (target: UnitRef | HeroRef, time: number) => {
    if (opts.perHit) cues.push(fx(time - opts.perHit.lead, opts.perHit.effectId, opts.perHit.source, [target], opts.element));
    else if (opts.impactEffectId && !covered.has(entityKey(target))) cues.push(fx(time, opts.impactEffectId, null, [target], opts.element));
  };

  for (const e of events) {
    const kind = kindOf(e);
    const time = prev ? prev.time + gap(prev, e, kind, opts.spacing) : opts.start;
    let commit = time;
    let tail = time + TIMINGS.cascade.tail;

    switch (e.type) {
      case 'damage': {
        const heavy = e.amount >= HEAVY_HIT;
        impactFor(e.target, time);
        cues.push(
          at(time, cue('entity.hit', { target: e.target, amount: e.amount, health: e.health, lethal: e.lethal, heavy, source: e.source, element: opts.element })),
          at(time, cue('number.float', { target: e.target, value: -e.amount, kind: e.cause === 'fatigue' ? 'fatigue' : 'damage', element: opts.element })),
        );
        if (e.target.kind === 'hero') cues.push(sfx(time, 'hero.damage', e.target));
        damaged.add(entityKey(e.target));
        totalDamage += e.amount;
        maxHit = Math.max(maxHit, e.amount);
        firstDamageAt ??= time;
        if (e.lethal && e.target.kind === 'hero' && !lethalHero) lethalHero = { side: e.target.side, at: time };
        break;
      }
      case 'divineShieldBroken':
        impactFor(e.unit, time);
        cues.push(at(time, cue('unit.shieldPop', { unit: e.unit, source: e.source })), sfx(time, 'unit.shieldPop', e.unit), fx(time, 'keyword.divineShield.pop', null, [e.unit]));
        firstDamageAt ??= time;
        break;
      case 'heal':
        if (opts.perHit) cues.push(fx(time - opts.perHit.lead, opts.perHit.effectId, opts.perHit.source, [e.target], opts.element));
        else if (!covered.has(entityKey(e.target))) cues.push(fx(early('heal.generic', time), 'heal.generic', e.source, [e.target], 'holy'));
        cues.push(
          at(time, cue('entity.heal', { target: e.target, amount: e.amount, health: e.health, source: e.source })),
          at(time, cue('number.float', { target: e.target, value: e.amount, kind: 'heal', element: opts.element })),
          sfx(time, 'heal', e.target),
        );
        break;
      case 'statsChanged': {
        const up = e.attackDelta + e.healthDelta >= 0;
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
          sfx(time, up ? 'unit.buff' : 'unit.debuff', e.unit),
        );
        const statFx = up ? 'stat.buff' : 'stat.debuff';
        if (!covered.has(entityKey(e.unit))) cues.push(fx(early(statFx, time), statFx, e.source, [e.unit], opts.element));
        break;
      }
      case 'keywordGained':
      case 'keywordLost': {
        const gained = e.type === 'keywordGained';
        cues.push(
          at(time, cue('unit.keyword', { unit: e.unit, keyword: e.keyword, gained, refreshed: e.type === 'keywordGained' ? e.refreshed : false })),
          sfx(time, gained ? KEYWORD_SOUNDS[e.keyword].gained : KEYWORD_SOUNDS[e.keyword].lost, e.unit),
        );
        const keywordFx = gained ? KEYWORD_EFFECTS[e.keyword].gained : KEYWORD_EFFECTS[e.keyword].lost;
        cues.push(fx(early(keywordFx, time), keywordFx, e.source, [e.unit]));
        break;
      }
      case 'manaChanged':
        cues.push(at(time, cue('mana.change', { side: e.side, delta: e.delta, reason: e.reason, mana: e.mana, maxMana: e.maxMana })));
        if (e.delta !== 0 && e.reason !== 'cardPlayed' && e.reason !== 'heroAbility') {
          cues.push(at(time, cue('number.float', { target: heroRef(e.side), value: e.delta, kind: 'mana' })));
          if (e.delta > 0) cues.push(sfx(time, 'mana.gain'), fx(time, 'mana.gain', e.source, [heroRef(e.side)], 'arcane'));
        }
        tail = time + TIMINGS.mana.duration;
        break;
      case 'overloadScheduled':
        cues.push(at(time, cue('mana.overload', { side: e.side, amount: e.amount, total: e.total })), sfx(time, 'mana.overload'), fx(time, 'mana.overload', e.source, [heroRef(e.side)], 'arcane'));
        break;
      case 'bonusManaScheduled':
        cues.push(at(time, cue('mana.bonus', { side: e.side, amount: e.amount, total: e.total })), sfx(time, 'mana.gain'));
        break;
      case 'cardDrawn':
        cues.push(
          at(time, cue('card.draw', { side: e.side, cardId: e.card.instanceId, card: e.card, handIndex: e.handIndex, fromDeck: true, flight: TIMINGS.draw.flight })),
          sfx(time, 'card.draw'),
        );
        tail = time + TIMINGS.draw.duration;
        break;
      case 'cardBurned':
        cues.push(at(time, cue('card.burn', { side: e.side, card: e.card, duration: TIMINGS.burn.duration })), sfx(time + 0.45, 'card.burn'));
        tail = time + TIMINGS.burn.duration;
        break;
      case 'cardAddedToHand':
        cues.push(
          at(time, cue('card.toHand', { side: e.side, cardId: e.card.instanceId, card: e.card, handIndex: e.handIndex, reason: e.reason, source: e.source })),
          sfx(time, 'card.toHand'),
        );
        tail = time + TIMINGS.hand.duration;
        break;
      case 'cardDiscarded':
        cues.push(at(time, cue('card.discard', { side: e.side, card: e.card, source: e.source })), sfx(time, 'card.discard'));
        tail = time + TIMINGS.hand.duration;
        break;
      case 'cardRemovedFromHand':
        cues.push(at(time, cue('card.expire', { side: e.side, card: e.card })));
        tail = time + TIMINGS.hand.duration;
        break;
      case 'cardTransformed':
        cues.push(at(time, cue('card.transform', { side: e.side, from: e.from, to: e.to, handIndex: e.handIndex })), sfx(time, 'card.transform'));
        tail = time + TIMINGS.hand.duration;
        break;
      case 'cardStolen':
        cues.push(at(time, cue('card.steal', { from: e.from, to: e.to, card: e.card, handIndex: e.handIndex, burned: e.burned })), sfx(time, 'card.steal'));
        tail = time + TIMINGS.hand.duration + 0.2;
        break;
      case 'cardsShuffledIntoDeck':
        cues.push(at(time, cue('card.shuffleIntoDeck', { side: e.side, count: e.cards.length, cards: e.cards, source: e.source })), sfx(time, 'card.shuffle'));
        tail = time + TIMINGS.hand.duration;
        break;
      case 'handRedrawn': {
        const duration = TIMINGS.redraw.base + TIMINGS.redraw.perCard * (e.returned.length + e.drawn.length);
        cues.push(
          at(time, cue('hand.redraw', { side: e.side, returned: e.returned.map((c) => c.instanceId), kept: e.kept, drawn: e.drawn, duration })),
          sfx(time, 'card.shuffle'),
        );
        commit = time + 0.45;
        tail = time + duration;
        break;
      }
      case 'unitSummoned': {
        if (e.unit.instanceId === null) break;
        const unit: UnitRef = { kind: 'unit', side: e.side, id: e.unit.instanceId };
        const s = TIMINGS.summon.token;
        cues.push(
          at(
            time,
            cue('unit.summon', {
              unit,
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
          fx(time, 'unit.summon.token', e.source, [unit], opts.element),
          sfx(time, 'unit.summon.token', unit),
        );
        tail = time + s.duration;
        break;
      }
      case 'unitTransformed':
        if (e.into.instanceId === null) break;
        cues.push(
          at(time, cue('unit.transform', { unit: e.unit, into: e.into.instanceId, intoCard: e.into, position: e.position, duration: TIMINGS.transform.duration })),
          fx(time, 'unit.transform', e.source, [{ kind: 'unit', side: e.unit.side, id: e.into.instanceId }], opts.element),
          sfx(time, 'unit.transform', e.unit),
        );
        tail = time + TIMINGS.transform.duration;
        break;
      case 'unitReturnedToHand':
        cues.push(
          at(time, cue('unit.toHand', { unit: e.unit, side: e.side, card: e.card, handIndex: e.handIndex, duration: TIMINGS.bounce.duration })),
          fx(time, 'unit.bounce', e.source, [e.unit], opts.element),
          sfx(time, 'unit.bounce', e.unit),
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
          fx(time, 'unit.control', e.source, [e.unit], opts.element),
          sfx(time, 'unit.control', e.unit),
        );
        tail = time + TIMINGS.control.duration;
        break;
      case 'heroHealthSwapped': {
        const swapAt = TIMINGS.swap.swapAt;
        cues.push(
          at(time, cue('hero.healthSwap', { heroes: e.heroes, swapAt })),
          fx(time, 'hero.swap', e.source, e.heroes.map((h) => heroRef(h.side)), 'shadow'),
          sfx(time, 'hero.swap'),
        );
        commit = time + swapAt;
        tail = time + TIMINGS.swap.duration;
        break;
      }
      case 'spellCountered':
        cues.push(at(time, cue('card.countered', { side: e.side, cardId: e.cardId, by: e.by })), sfx(time, 'card.countered'));
        tail = time + TIMINGS.countered.duration;
        break;
      case 'unitDied': {
        const d = TIMINGS.death;
        const custom = cardEffects(e.card.name)?.death;
        cues.push(
          at(time, cue('unit.die', { unit: e.unit, card: e.card, cause: e.cause, crackFor: d.crack, reflowAfter: d.reflow })),
          fx(time, custom ?? 'unit.death', null, [e.unit], elementOfCard(e.card.name, 'arcane')),
          sfx(time + d.crack, 'unit.death', e.unit),
        );
        deaths += 1;
        tail = time + d.tail;
        break;
      }
      case 'unitRemoved':
        cues.push(
          at(time, cue('unit.remove', { unit: e.unit, card: e.card, reason: e.reason, reflowAfter: TIMINGS.death.reflow })),
          fx(time, 'unit.banish', null, [e.unit]),
          sfx(time, 'unit.banish', e.unit),
        );
        deaths += 1;
        tail = time + TIMINGS.death.tail;
        break;
      default:
        break;
    }

    commitAt.push(Math.max(commit, commitAt.length > 0 ? commitAt[commitAt.length - 1] : 0));
    floor = commitAt[commitAt.length - 1];
    end = Math.max(end, tail);
    prev = { e, kind, time };
  }

  const segment: Segment = {
    commitAt,
    cues,
    lastCommit: commitAt.length > 0 ? commitAt[commitAt.length - 1] : opts.start,
    end,
    damageTargets: damaged.size,
    totalDamage,
    maxHit,
    lethalHero,
    deaths,
  };
  if (opts.accents !== false) segment.cues.push(...accentCues(segment, opts.spacing, firstDamageAt));
  return segment;
}

/** Lethal blow: freeze, slow motion, camera on the falling hero, heavy shake. */
export function lethalAccent(side: Side, time: number): TimedCue[] {
  const a = TIMINGS.accents.lethal;
  return [
    at(time, cue('time.hitStop', { ms: a.hitStopMs })),
    at(time, cue('time.slowMotion', { ms: a.slowMoMs, scale: a.slowMoScale })),
    at(time, cue('camera.focus', { on: heroRef(side), strength: 'strong', duration: a.focusFor })),
    at(time, cue('camera.shake', { level: 'heavy' })),
  ];
}

function accentCues(s: Segment, spacing: Spacing, firstDamageAt: number | null): TimedCue[] {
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
  return [];
}

/** Spacing for a cause's hits: one shot for many targets, one by one when a target is hit twice. */
export function spacingFor(events: readonly GameEvent[], forceSequential: boolean): Spacing {
  if (forceSequential) return 'sequential';
  const hits = events.filter((e) => e.type === 'damage' || e.type === 'divineShieldBroken');
  const keys = hits.map((e) => entityKey(primaryTarget(e) as EntityRef));
  return new Set(keys).size < keys.length ? 'sequential' : 'area';
}
