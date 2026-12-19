import { heroRef } from '../../../domain/entities';
import type { GameEvent, GameEventOf } from '../../../domain/events';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec } from '../../director/planner';
import { at, chainLength, chainSource, composeChain, elementOfEntity, fx, isDeathEvent, isEffectEvent } from '../compose';
import { TIMINGS } from '../timings';

/**
 * Effects without an open cause in front of them: turn-start draws and resets, overload and
 * bonus mana, Fate Token, Phantom Mirage returning, deaths outside a chain, fatigue.
 */

/** Empty deck: dust and a skull from the deck, then the hit on the hero. */
export const fatigueRule: BeatRule = {
  id: 'fatigue',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'fatigue') return 0;
    const next = queue[1];
    return next?.type === 'damage' && next.cause === 'fatigue' && next.target.kind === 'hero' && next.target.side === head.side ? 2 : 1;
  },
  build(events, ctx): BeatSpec {
    const head = events[0] as GameEventOf<'fatigue'>;
    const f = TIMINGS.fatigue;
    const segment = composeChain(events.slice(1), { start: f.impactAt, outer: [], outerSourceless: true, spacing: 'together', element: 'shadow' }, ctx);
    return {
      kind: 'fatigue',
      duration: Math.max(f.duration, segment.end),
      hold: Math.max(f.hold, segment.lastCommit + 0.1),
      commitAt: [0, ...segment.commitAt],
      cues: [at(0, cue('hero.fatigue', { side: head.side, amount: head.amount, impactAt: f.impactAt })), fx(0, 'deck.fatigue', null, [heroRef(head.side)], 'shadow'), ...segment.cues],
      accents: segment.lethalHero ? ['lethal'] : [],
    };
  },
};

function sourcelessRun(queue: readonly GameEvent[]): number {
  let n = 0;
  while (n < queue.length) {
    const e = queue[n];
    if ((isEffectEvent(e) && chainSource(e) === null) || (n > 0 && isDeathEvent(e))) n += 1;
    else break;
  }
  return n;
}

/**
 * A run of effects from one source with no open cause (or from no source at all), plus the deaths
 * and reactions they set off. Plays in place, relaxed: draws fly one after another, numbers pop.
 */
export const orphanEffectsRule: BeatRule = {
  id: 'effects',
  match(queue) {
    const head = queue[0];
    if (!isEffectEvent(head)) return 0;
    const source = chainSource(head);
    if (!source) return Math.max(1, sourcelessRun(queue));
    return Math.max(1, chainLength(queue, 0, [source]));
  },
  build(events, ctx): BeatSpec {
    const source = chainSource(events[0]);
    const element = elementOfEntity(source, ctx);
    const segment = composeChain(
      events,
      {
        start: TIMINGS.standaloneEffect.start,
        outer: source ? [source] : [],
        outerSourceless: source === null,
        spacing: 'calm',
        element,
        impactEffectId: source && source.kind !== 'card' ? `impact.${element ?? 'arcane'}` : null,
      },
      ctx,
    );
    return {
      kind: 'effects',
      duration: Math.max(segment.end, segment.lastCommit + 0.3),
      hold: segment.lastCommit + TIMINGS.cascade.holdPad,
      commitAt: segment.commitAt,
      cues: segment.cues,
      // Turn-start bookkeeping (draws, mana) does not hold the player's input for long.
      blocksInput: true,
      accents: segment.lethalHero ? ['lethal'] : [],
    };
  },
};

/** Deaths outside a chain (Phantom Mirage with no room, a sourceless "destroyed"), with their reactions. */
export const deathsRule: BeatRule = {
  id: 'deaths',
  match(queue) {
    if (!isDeathEvent(queue[0])) return 0;
    return Math.max(1, chainLength(queue, 0, []));
  },
  build(events, ctx): BeatSpec {
    const d = TIMINGS.death.standalone;
    const segment = composeChain(events, { start: d.commitAt, outer: [], spacing: 'area', element: null }, ctx);
    return {
      kind: 'deaths',
      duration: Math.max(d.duration, segment.end),
      hold: Math.max(d.hold, segment.lastCommit + TIMINGS.cascade.holdPad),
      commitAt: segment.commitAt,
      cues: segment.cues,
    };
  },
};

/** A miss outside a fight beat (defensive). */
export const missRule: BeatRule = {
  id: 'miss',
  match: (queue) => (queue[0].type === 'attackMissed' ? 1 : 0),
  build(events) {
    const e = events[0] as GameEventOf<'attackMissed'>;
    return {
      kind: 'miss',
      duration: 0.6,
      hold: 0.3,
      commitAt: 0,
      cues: [
        at(0, cue('unit.miss', { attacker: e.attacker, target: e.target, counterAttack: e.counterAttack })),
        at(0, cue('number.float', { target: e.target, value: 0, kind: 'damage', variant: 'miss' })),
      ],
    };
  },
};

/** Unknown events and anything else: applied at once, shown as nothing (the snapshot settles it). */
export const instantRule: BeatRule = {
  id: 'instant',
  match: () => 1,
  build: () => ({ kind: 'instant', duration: 0, blocksInput: false }),
};
