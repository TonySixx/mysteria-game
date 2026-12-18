import { cardRef, entityKey, heroRef, sameEntity, type EntityRef } from '../../domain/entities';
import { eventSource, primaryTarget, type GameEvent, type GameEventOf } from '../../domain/events';
import { castEffectFor, heroPowerEffects } from '../../vfx/catalog/cardEffects';
import { cue, type Cue } from '../cues';
import type { BeatRule, BeatSpec, TimedCue } from '../director/planner';
import { HEAVY_HIT, TIMINGS } from './timings';

/**
 * Core presentation rules: how runs of events become beats. Owned by WP-MATCH.
 * Each rule is small and independent; order of the exported list is the priority.
 */

const at = (time: number, c: Cue): TimedCue => ({ at: time, cue: c });

/** Events that are "effects landing on something" and can play simultaneously. */
const EFFECT_TYPES = new Set<GameEvent['type']>([
  'damage',
  'heal',
  'divineShieldBroken',
  'keywordGained',
  'keywordLost',
  'statsChanged',
]);

function isEffect(event: GameEvent): boolean {
  return EFFECT_TYPES.has(event.type);
}

/** Counts leading events of `queue` (from `start`) that satisfy `pred`. */
function countWhile(queue: readonly GameEvent[], start: number, pred: (e: GameEvent) => boolean): number {
  let n = 0;
  while (start + n < queue.length && pred(queue[start + n])) n += 1;
  return n;
}

/** Floating numbers + small reactions for effect events, all at `time`. */
function effectCues(events: readonly GameEvent[], time: number): TimedCue[] {
  const cues: TimedCue[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'damage':
        cues.push(at(time, cue('number.float', { target: e.target, value: -e.amount, kind: 'damage' })));
        if (e.amount >= HEAVY_HIT) cues.push(at(time, cue('camera.shake', { level: 'light' })));
        break;
      case 'heal':
        cues.push(at(time, cue('number.float', { target: e.target, value: e.amount, kind: 'heal' })));
        break;
      case 'divineShieldBroken':
        cues.push(at(time, cue('unit.shieldPop', { unit: e.unit })));
        break;
      case 'keywordGained':
      case 'keywordLost':
        cues.push(at(time, cue('unit.keyword', { unit: e.unit, keyword: e.keyword, gained: e.type === 'keywordGained' })));
        break;
      case 'statsChanged':
        cues.push(at(time, cue('unit.stats', { unit: e.unit, attackDelta: e.attackDelta, healthDelta: e.healthDelta })));
        break;
      default:
        break;
    }
  }
  return cues;
}

function uniqueTargets(events: readonly GameEvent[]): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const e of events) {
    const target = primaryTarget(e);
    if (target) seen.set(entityKey(target), target);
  }
  return [...seen.values()];
}

/** attackDeclared + the simultaneous combat hits that follow it. */
export const attackRule: BeatRule = {
  id: 'attack',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'attackDeclared') return 0;
    const fighters = [head.attacker, head.target].filter((x): x is NonNullable<typeof x> => x !== null);
    const involves = (ref: EntityRef | null) => fighters.some((f) => sameEntity(f, ref));
    return (
      1 +
      countWhile(queue, 1, (e) => {
        if (e.type === 'attackMissed') return involves(e.attacker);
        if (e.type === 'damage' || e.type === 'divineShieldBroken') return involves(primaryTarget(e)) && (e.source === null || involves(e.source));
        if (e.type === 'keywordGained' || e.type === 'keywordLost') return involves(e.unit) && involves(e.source);
        return false;
      })
    );
  },
  build(events) {
    const head = events[0] as GameEventOf<'attackDeclared'>;
    const hits = events.slice(1);
    const { impactAt, duration, hold } = TIMINGS.attack;
    const cues: TimedCue[] = [];
    if (head.target) {
      cues.push(at(0, cue('unit.attack', { attacker: head.attacker, target: head.target, impactAt, duration })));
      const heavy = hits.some((e) => e.type === 'damage' && e.amount >= HEAVY_HIT);
      const struck = uniqueTargets(hits.filter((e) => e.type === 'damage' || e.type === 'divineShieldBroken'));
      if (struck.length > 0) {
        cues.push(at(impactAt, cue('fx.effect', { effectId: heavy ? 'impact.heavy' : 'impact.melee', source: head.attacker, targets: struck })));
      }
    }
    for (const miss of hits.filter((e): e is GameEventOf<'attackMissed'> => e.type === 'attackMissed')) {
      cues.push(at(impactAt, cue('unit.miss', { attacker: miss.attacker, target: miss.target })));
    }
    cues.push(...effectCues(hits, impactAt));
    return { kind: 'attack', duration, hold, commitAt: [0, ...hits.map(() => impactAt)], cues };
  },
};

/** spellCast + every effect it causes (source = the spell card), played as one spell. */
export const spellRule: BeatRule = {
  id: 'spell',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'spellCast' || head.card.instanceId === null) return 0;
    const source = cardRef(head.side, head.card.instanceId);
    return 1 + countWhile(queue, 1, (e) => sameEntity(eventSource(e), source));
  },
  build(events, ctx) {
    const head = events[0] as GameEventOf<'spellCast'>;
    return castBeat('spell', events, 1, heroRef(head.side), castEffectFor(head.card.name), ctx.effectTiming);
  },
};

/** heroAbilityUsed (+ its mana payment) + effects whose source is that hero. */
export const heroPowerRule: BeatRule = {
  id: 'heroPower',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'heroAbilityUsed') return 0;
    const hero = heroRef(head.side);
    return 1 + countWhile(queue, 1, (e) => sameEntity(eventSource(e), hero) || (e.type === 'manaChanged' && e.side === head.side && e.reason === 'heroAbility'));
  },
  build(events, ctx) {
    const head = events[0] as GameEventOf<'heroAbilityUsed'>;
    const fx = heroPowerEffects(head.heroId);
    const spec = castBeat('heroPower', events, 1, heroRef(head.side), fx.cast ?? `projectile.${fx.element}`, ctx.effectTiming);
    return { ...spec, cues: [at(0, cue('hero.ability', { side: head.side, heroId: head.heroId })), ...(spec.cues ?? [])] };
  },
};

/** Shared shape of "something casts an effect at targets": cast at 0, effects commit at impact. */
function castBeat(
  kind: string,
  events: readonly GameEvent[],
  leading: number,
  caster: EntityRef,
  effectId: string,
  timing: (id: string) => { impactAt: number; duration: number; hold: number },
): BeatSpec {
  const effects = events.slice(leading);
  const t = timing(effectId);
  const targets = uniqueTargets(effects);
  const cues: TimedCue[] = [at(0, cue('fx.effect', { effectId, source: caster, targets: targets.length > 0 ? targets : [caster] }))];
  cues.push(...effectCues(effects, t.impactAt));
  const commitAt = [...events.slice(0, leading).map(() => 0), ...effects.map(() => t.impactAt)];
  return { kind, duration: Math.max(t.duration, t.impactAt + 0.6), hold: t.hold, commitAt, cues };
}

/** cardPlayed (+ the mana it cost): the card leaves the hand. */
export const playCardRule: BeatRule = {
  id: 'playCard',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'cardPlayed') return 0;
    const next = queue[1];
    return next && next.type === 'manaChanged' && next.side === head.side && next.reason === 'cardPlayed' ? 2 : 1;
  },
  build(events) {
    const head = events[0] as GameEventOf<'cardPlayed'>;
    const isUnit = head.card.type === 'unit';
    const { duration, holdUnit, holdSpell } = TIMINGS.playCard;
    return {
      kind: 'playCard',
      duration,
      hold: isUnit ? holdUnit : holdSpell,
      commitAt: 0,
      cues: [
        at(0, cue('card.play', { side: head.side, card: head.card, handIndex: head.handIndex })),
        at(0, cue('sfx.play', { id: isUnit ? 'card.play.unit' : 'card.play.spell' })),
      ],
    };
  },
};

/** One or more units entering play from the same source (Mirror Image, Legion Commander…). */
export const summonRule: BeatRule = {
  id: 'summon',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'unitSummoned') return 0;
    const sameSource = (e: GameEventOf<'unitSummoned'>) => (head.source === null ? e.source === null : sameEntity(e.source, head.source));
    return 1 + countWhile(queue, 1, (e) => e.type === 'unitSummoned' && e.side === head.side && e.reason === head.reason && sameSource(e));
  },
  build(events) {
    const summons = events as ReadonlyArray<GameEventOf<'unitSummoned'>>;
    const legendary = summons.length === 1 && summons[0].unit.rarity === 'legendary' && summons[0].reason === 'played';
    const base = legendary ? TIMINGS.summonLegendary : TIMINGS.summon;
    const stagger = TIMINGS.summon.stagger;
    const cues: TimedCue[] = [];
    summons.forEach((e, i) => {
      if (e.unit.instanceId === null) return;
      const unit = { kind: 'unit' as const, side: e.side, id: e.unit.instanceId };
      cues.push(at(i * stagger, cue('unit.summon', { unit, position: e.position, legendary, reason: e.reason })));
      cues.push(at(i * stagger, cue('fx.effect', { effectId: legendary ? 'unit.summon.legendary' : 'unit.summon', source: null, targets: [unit] })));
    });
    const spread = stagger * (summons.length - 1);
    return { kind: 'summon', duration: base.duration + spread, hold: base.hold + spread, commitAt: summons.map((_, i) => i * stagger), cues };
  },
};

/** A wave of deaths/removals plays together: crack (tokens still there), then commit + shatter. */
export const deathRule: BeatRule = {
  id: 'deaths',
  match(queue) {
    return countWhile(queue, 0, (e) => e.type === 'unitDied' || e.type === 'unitRemoved');
  },
  build(events) {
    const { commitAt, duration, hold } = TIMINGS.death;
    const dying = events as ReadonlyArray<GameEventOf<'unitDied'> | GameEventOf<'unitRemoved'>>;
    const cues: TimedCue[] = [at(0, cue('fx.effect', { effectId: 'unit.death', source: null, targets: dying.map((e) => e.unit) }))];
    for (const e of dying) {
      cues.push(
        e.type === 'unitDied'
          ? at(commitAt, cue('unit.die', { unit: e.unit, card: e.card, cause: e.cause }))
          : at(commitAt, cue('unit.remove', { unit: e.unit, card: e.card, reason: e.reason })),
      );
    }
    cues.push(at(commitAt, cue('sfx.play', { id: 'unit.death' })));
    return { kind: 'deaths', duration, hold, commitAt, cues };
  },
};

/** Consecutive draws/burns of one player, staggered. */
export const drawRule: BeatRule = {
  id: 'draw',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'cardDrawn' && head.type !== 'cardBurned') return 0;
    return countWhile(queue, 0, (e) => (e.type === 'cardDrawn' || e.type === 'cardBurned') && e.side === head.side);
  },
  build(events) {
    const { duration, hold, stagger } = TIMINGS.draw;
    const cues: TimedCue[] = [];
    events.forEach((e, i) => {
      if (e.type === 'cardDrawn') cues.push(at(i * stagger, cue('card.draw', { side: e.side, cardId: e.card.instanceId, handIndex: e.handIndex, fromDeck: true })));
      if (e.type === 'cardBurned') cues.push(at(i * stagger, cue('card.burn', { side: e.side, card: e.card })));
    });
    const spread = stagger * (events.length - 1);
    return { kind: 'draw', duration: duration + spread, hold: hold + spread, commitAt: events.map((_, i) => i * stagger), cues };
  },
};

/**
 * Simultaneous effects from one source that were not part of a spell/power/attack beat
 * (battlecries, triggers, deathrattles, auras, fatigue). A unit source shoots its element's
 * projectile at the targets; a sourceless effect just shows the numbers.
 */
export const effectGroupRule: BeatRule = {
  id: 'effects',
  match(queue) {
    const head = queue[0];
    if (!isEffect(head)) return 0;
    const source = eventSource(head);
    return countWhile(queue, 0, (e) => isEffect(e) && (source === null ? eventSource(e) === null : sameEntity(eventSource(e), source)));
  },
  build(events, ctx) {
    const source = eventSource(events[0]);
    const targets = uniqueTargets(events);
    const selfTargeted = source !== null && targets.length === 1 && sameEntity(targets[0], source);
    if (source && (source.kind === 'unit' || source.kind === 'hero') && !selfTargeted) {
      return castBeat('effects', events, 0, source, 'projectile.arcane', ctx.effectTiming);
    }
    const { duration, hold } = TIMINGS.effectGroup;
    return { kind: 'effects', duration, hold, commitAt: 0, cues: effectCues(events, 0) };
  },
};

/** Single-event beats with a fixed look. */
export const simpleRule: BeatRule = {
  id: 'simple',
  match(queue) {
    switch (queue[0].type) {
      case 'gameStarted':
      case 'turnStarted':
      case 'turnEnded':
      case 'triggered':
      case 'secretSet':
      case 'secretTriggered':
      case 'gameOver':
      case 'manaChanged':
        return 1;
      default:
        return 0;
    }
  },
  build(events) {
    const e = events[0];
    switch (e.type) {
      case 'gameStarted':
        return { kind: 'gameStart', ...TIMINGS.gameStart, cues: [at(0, cue('game.start', { firstSide: e.firstSide }))] };
      case 'turnStarted':
        return { kind: 'turnStart', ...TIMINGS.turnStart, cues: [at(0, cue('turn.start', { side: e.side, turn: e.turn }))] };
      case 'turnEnded':
        return { kind: 'turnEnd', ...TIMINGS.turnEnd, cues: [at(0, cue('turn.end', { side: e.side }))] };
      case 'triggered':
        return { kind: 'trigger', ...TIMINGS.trigger, cues: [at(0, cue('unit.trigger', { unit: e.source, trigger: e.trigger }))] };
      case 'secretSet':
        return { kind: 'secretSet', ...TIMINGS.secretSet, cues: [at(0, cue('secret.set', { side: e.side }))] };
      case 'secretTriggered': {
        const { commitAt, duration, hold } = TIMINGS.secretReveal;
        return { kind: 'secretReveal', duration, hold, commitAt, cues: [at(0, cue('secret.reveal', { side: e.side, card: e.secret }))] };
      }
      case 'gameOver':
        return {
          kind: 'gameOver',
          ...TIMINGS.gameOver,
          cues: [at(0, cue('game.over', { result: { winner: e.winner, reason: e.reason, surrenderedBy: e.surrenderedBy } }))],
        };
      case 'manaChanged':
        return { kind: 'mana', ...TIMINGS.mana, blocksInput: false, cues: [at(0, cue('mana.change', { side: e.side, delta: e.delta, reason: e.reason }))] };
      default:
        return { kind: 'generic', ...TIMINGS.generic };
    }
  },
};

/** Fallback: anything else gets a short generic beat so it is never instant-and-invisible. */
export const genericRule: BeatRule = {
  id: 'generic',
  match: () => 1,
  build(events) {
    const e = events[0];
    if (e.type === 'unknown' || e.type === 'attackCancelled' || e.type === 'spellCountered') return { kind: 'instant', duration: 0, blocksInput: false };
    return { kind: 'generic', ...TIMINGS.generic };
  },
};

