import { entityKey, sameEntity, type EntityRef, type TargetRef, type UnitRef } from '../../../domain/entities';
import { primaryTarget, type GameEvent, type GameEventOf } from '../../../domain/events';
import { cardEffects } from '../../../vfx/catalog/cardEffects';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec, CauseInfo, PlanContext, TimedCue } from '../../director/planner';
import { at, composeSegment, fx, isDeathEvent, lethalAccent, sfx } from '../compose';
import { HEAVY_HIT, TIMINGS } from '../timings';

/**
 * Attacks (style bible §1.6): wind-up tilt → lunge → contact (state commits, hit-stop, flash,
 * shock ring, numbers) → recoil and return; deaths crack and shatter right after the contact.
 * Both hits land together (PROTOCOL §5.3: attacker's hit, counter-hit, then deaths).
 *
 * When something happens between the declaration and the hits (a secret springs, an on-attack
 * ability fires), the attacker winds up and HOLDS (`unit.attackWindup`); the strike plays when
 * the hits arrive (`resume`), or the attack is called off (`attackCancelled`).
 *
 * WIP (2026-12-19): written, not yet typechecked or tested.
 */

const attackKey = (attackerId: string) => `attack:${attackerId}`;

function isHitOrMiss(e: GameEvent): boolean {
  return e.type === 'damage' || e.type === 'divineShieldBroken' || e.type === 'attackMissed';
}

/** A hit of this fight: from one fighter onto the other. */
function isFightHit(e: GameEvent, attacker: EntityRef, target: EntityRef | null): boolean {
  if (!target || !isHitOrMiss(e)) return false;
  if (e.type === 'attackMissed') return sameEntity(e.attacker, attacker) || sameEntity(e.attacker, target);
  if (e.type === 'damage' && e.cursed) return false; // the curse is its own cause (`triggered` first)
  const source = e.source;
  const victim = primaryTarget(e);
  return (sameEntity(source, attacker) && sameEntity(victim, target)) || (sameEntity(source, target) && sameEntity(victim, attacker));
}

function fightLength(queue: readonly GameEvent[], from: number, attacker: EntityRef, target: EntityRef | null): number {
  let n = 0;
  for (let i = from; i < queue.length; i += 1) {
    const e = queue[i];
    if (isFightHit(e, attacker, target) || (isDeathEvent(e) && n > 0)) n += 1;
    else break;
  }
  return n;
}

function attackTimings(side: 'self' | 'opponent', resume: boolean) {
  if (resume) return { windup: 0, impactAt: TIMINGS.attack.resume.impactAt };
  return side === 'self' ? TIMINGS.attack.self : TIMINGS.attack.opponent;
}

function uniqueStruck(hits: readonly GameEvent[]): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const e of hits) {
    if (e.type !== 'damage' && e.type !== 'divineShieldBroken') continue;
    const t = primaryTarget(e);
    if (t) seen.set(entityKey(t), t);
  }
  return [...seen.values()];
}

function strikeBeat(attacker: UnitRef, target: TargetRef, hits: readonly GameEvent[], resume: boolean, leading: number, ctx: PlanContext): BeatSpec {
  const { windup, impactAt } = attackTimings(attacker.side, resume);
  const damages = hits.filter((e): e is GameEventOf<'damage'> => e.type === 'damage');
  const heavy = damages.some((e) => e.amount >= HEAVY_HIT);
  const lethal = damages.some((e) => e.lethal);
  const attackerFace = ctx.card(attacker.id);
  const impactId = (attackerFace && cardEffects(attackerFace.name)?.attackImpact) ?? (heavy ? 'impact.heavy' : 'impact.melee');

  const cues: TimedCue[] = [at(0, cue('unit.attack', { attacker, target, windup, impactAt, duration: impactAt + TIMINGS.attack.recover, heavy, lethal, resume }))];
  if (!resume) cues.push(sfx(0, 'unit.attack.windup', attacker));
  const struck = uniqueStruck(hits);
  if (struck.length > 0) cues.push(fx(impactAt, impactId, attacker, struck, 'physical'), sfx(impactAt, heavy ? 'unit.attack.impact.heavy' : 'unit.attack.impact', target));
  for (const miss of hits.filter((e): e is GameEventOf<'attackMissed'> => e.type === 'attackMissed')) {
    cues.push(
      at(impactAt, cue('unit.miss', { attacker: miss.attacker, target: miss.target, counterAttack: miss.counterAttack })),
      at(impactAt, cue('number.float', { target: miss.target, value: 0, kind: 'miss' })),
      sfx(impactAt, 'unit.attack.miss', miss.target),
    );
  }

  const segment = composeSegment(
    hits.filter((e) => e.type !== 'attackMissed'),
    { start: impactAt, spacing: 'together', element: 'physical', accents: false, covered: new Set(struck.map(entityKey)) },
    ctx,
  );
  cues.push(...segment.cues);
  const commitAt: number[] = [];
  let k = 0;
  for (const e of hits) {
    if (e.type === 'attackMissed') commitAt.push(impactAt);
    else commitAt.push(segment.commitAt[k++]);
  }
  for (let i = 1; i < commitAt.length; i += 1) commitAt[i] = Math.max(commitAt[i], commitAt[i - 1]);

  const accents: string[] = [];
  if (segment.lethalHero) {
    cues.push(...lethalAccent(segment.lethalHero.side, impactAt));
    accents.push('lethal');
  } else if (heavy) {
    cues.push(at(impactAt, cue('time.hitStop', { ms: TIMINGS.accents.heavyHitStopMs })), at(impactAt, cue('camera.shake', { level: 'medium' })));
    accents.push('heavy');
  } else if (struck.length > 0) {
    cues.push(at(impactAt, cue('time.hitStop', { ms: TIMINGS.accents.hitStopMs })));
  }

  const lastCommit = commitAt.length > 0 ? commitAt[commitAt.length - 1] : impactAt;
  const duration = Math.max(impactAt + TIMINGS.attack.recover, segment.end);
  const hold = Math.max(impactAt + TIMINGS.attack.holdAfterImpact, lastCommit + 0.1);
  return {
    kind: resume ? 'attack.resume' : 'attack',
    duration,
    hold: Math.min(hold, duration),
    commitAt: [...Array<number>(leading).fill(0), ...commitAt],
    cues,
    accents,
  };
}

function attackCause(attacker: UnitRef, target: TargetRef | null, pending: boolean): CauseInfo {
  return {
    key: attackKey(attacker.id),
    entity: attacker,
    kind: 'attack',
    name: 'attack',
    element: 'physical',
    effectId: null,
    targets: target ? [attacker, target] : [attacker],
    ...(pending ? { attackPending: { target } } : {}),
  };
}

/** attackDeclared [+ both hits + the deaths they cause]. */
export const attackRule: BeatRule = {
  id: 'attack',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'attackDeclared') return 0;
    return 1 + fightLength(queue, 1, head.attacker, head.target);
  },
  build(events, ctx): BeatSpec {
    const head = events[0] as GameEventOf<'attackDeclared'>;
    const claims = head.attacker.side === 'self' && ctx.expect?.kind === 'attack' && ctx.expect.attackerId === head.attacker.id;
    if (events.length === 1 || !head.target) {
      const { windup } = attackTimings(head.attacker.side, false);
      const w = TIMINGS.attack.windupHold;
      return {
        kind: 'attack.windup',
        duration: w.duration,
        hold: w.hold,
        commitAt: 0,
        cues: [at(0, cue('unit.attackWindup', { attacker: head.attacker, target: head.target, windup })), sfx(0, 'unit.attack.windup', head.attacker)],
        opens: [attackCause(head.attacker, head.target, true)],
        claimsOwnAction: claims,
      };
    }
    const spec = strikeBeat(head.attacker, head.target, events.slice(1), false, 1, ctx);
    return { ...spec, opens: [attackCause(head.attacker, head.target, false)], claimsOwnAction: claims };
  },
};

function openFight(e: GameEvent, ctx: PlanContext): CauseInfo | undefined {
  for (let i = ctx.openCauses.length - 1; i >= 0; i -= 1) {
    const c = ctx.openCauses[i];
    if (c.kind !== 'attack' || c.entity.kind !== 'unit') continue;
    const target = c.attackPending ? c.attackPending.target : (c.targets[1] ?? null);
    if (isFightHit(e, c.entity, target)) return c;
  }
  return undefined;
}

/** Hits after an interruption: the held wind-up strikes (`resume`) or a delayed counter-hit lands. */
export const attackResumeRule: BeatRule = {
  id: 'attackResume',
  match(queue, ctx) {
    const fight = openFight(queue[0], ctx);
    if (!fight) return 0;
    const target = fight.attackPending ? fight.attackPending.target : (fight.targets[1] ?? null);
    return fightLength(queue, 0, fight.entity, target);
  },
  build(events, ctx): BeatSpec {
    const fight = openFight(events[0], ctx) as CauseInfo;
    const attacker = fight.entity as UnitRef;
    const target = (fight.attackPending ? fight.attackPending.target : fight.targets[1]) as TargetRef;
    if (fight.attackPending) {
      const spec = strikeBeat(attacker, target, events, true, 0, ctx);
      return { ...spec, opens: [attackCause(attacker, target, false)] };
    }
    const start = TIMINGS.standaloneEffect.start;
    const segment = composeSegment(events.filter((e) => e.type !== 'attackMissed'), { start, spacing: 'together', element: 'physical', impactEffectId: 'impact.melee' }, ctx);
    const commitAt: number[] = [];
    let k = 0;
    for (const e of events) commitAt.push(e.type === 'attackMissed' ? start : segment.commitAt[k++]);
    for (let i = 1; i < commitAt.length; i += 1) commitAt[i] = Math.max(commitAt[i], commitAt[i - 1]);
    const cues = [...segment.cues];
    for (const miss of events.filter((e): e is GameEventOf<'attackMissed'> => e.type === 'attackMissed')) {
      cues.push(at(start, cue('unit.miss', { attacker: miss.attacker, target: miss.target, counterAttack: miss.counterAttack })));
    }
    const last = commitAt[commitAt.length - 1] ?? 0;
    return { kind: 'attack.followUp', duration: Math.max(segment.end, last + 0.3), hold: last + TIMINGS.cascade.holdPad, commitAt, cues };
  },
};

/** The attack did not happen: the held wind-up settles back. */
export const attackCancelRule: BeatRule = {
  id: 'attackCancel',
  match: (queue) => (queue[0].type === 'attackCancelled' ? 1 : 0),
  build(events) {
    const e = events[0] as GameEventOf<'attackCancelled'>;
    const c = TIMINGS.attack.cancel;
    return {
      kind: 'attack.cancel',
      duration: c.duration,
      hold: c.hold,
      commitAt: 0,
      cues: [at(0, cue('unit.attackCancel', { attacker: e.attacker, reason: e.reason }))],
      closes: e.attacker ? [attackKey(e.attacker.id)] : [],
    };
  },
};
