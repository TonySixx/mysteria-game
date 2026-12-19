import { entityKey, sameEntity, type EntityRef, type TargetRef, type UnitRef } from '../../../domain/entities';
import { primaryTarget, type GameEvent, type GameEventOf } from '../../../domain/events';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec, CauseInfo, PlanContext, TimedCue } from '../../director/planner';
import { at, chainLength, composeChain, elementOfCard, fx, lethalAccent, outcomesFor } from '../compose';
import { HEAVY_HIT, TIMINGS } from '../timings';

/**
 * Attacks (style bible §1.6): wind-up tilt → lunge → contact (state commits, hit-stop, flash,
 * shock ring, numbers) → recoil and return; deaths crack and shatter right after the contact,
 * then on-hit / on-kill / on-death reactions and a cursed unit's extra hit — all one beat.
 * Both hits land together (PROTOCOL §5.3: attacker's hit, counter-hit, then deaths).
 *
 * When a secret springs between the declaration and the hits, the attacker winds up and HOLDS
 * (`unit.attackWindup`); the strike plays when the hits arrive (`resume`), or the attack is
 * called off (`attackCancelled`).
 */

export const attackKey = (attackerId: string) => `attack:${attackerId}`;

/** A hit or miss of this fight: from one fighter onto the other. */
export function isFightHit(e: GameEvent, attacker: EntityRef, target: EntityRef | null): boolean {
  if (!target) return false;
  if (e.type === 'attackMissed') return sameEntity(e.attacker, attacker) || sameEntity(e.attacker, target);
  if (e.type !== 'damage' && e.type !== 'divineShieldBroken') return false;
  if (e.type === 'damage' && e.cursed) return false; // the curse is its own cause (`triggered` first)
  const victim = primaryTarget(e);
  return (sameEntity(e.source, attacker) && sameEntity(victim, target)) || (sameEntity(e.source, target) && sameEntity(victim, attacker));
}

function attackTimings(side: 'self' | 'opponent', resume: boolean): { windup: number; impactAt: number } {
  if (resume) return { windup: 0, impactAt: TIMINGS.attack.resume.impactAt };
  return side === 'self' ? TIMINGS.attack.self : TIMINGS.attack.opponent;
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

/** The strike and everything it sets off. `leading` = events before the chain (attackDeclared). */
function strikeBeat(attacker: UnitRef, target: TargetRef, chain: readonly GameEvent[], resume: boolean, leading: number, ctx: PlanContext): BeatSpec {
  const { windup, impactAt } = attackTimings(attacker.side, resume);
  const fight = chain.filter((e) => isFightHit(e, attacker, target));
  const damages = fight.filter((e): e is GameEventOf<'damage'> => e.type === 'damage');
  const heavy = damages.some((e) => e.amount >= HEAVY_HIT);
  const lethal = damages.some((e) => e.lethal);
  const struck = dedupe(fight.filter((e) => e.type !== 'attackMissed').map((e) => primaryTarget(e) as EntityRef));
  // The attacker's catalogue element tints its swing and impact (physical when it has none).
  const attackerFace = ctx.card(attacker.id);
  const element = elementOfCard(ctx.effects, attackerFace?.name, 'physical');

  const segment = composeChain(
    chain,
    {
      start: impactAt,
      origin: windup,
      outer: [attacker, target],
      spacing: 'together',
      element,
      accents: false,
      covered: new Set(struck.map(entityKey)),
      impactEffectId: 'impact.melee',
    },
    ctx,
  );
  // The contact is the first fight hit (later when an on-attack ability played first).
  const firstFight = chain.findIndex((e) => isFightHit(e, attacker, target));
  const contact = firstFight >= 0 ? segment.commitAt[firstFight] : impactAt;

  const impactId = (attackerFace && ctx.effects.card(attackerFace.name)?.attackImpact) ?? (heavy ? 'impact.heavy' : 'impact.melee');
  const cues: TimedCue[] = [
    at(0, cue('unit.attack', { attacker, target, windup, impactAt: contact, duration: contact + TIMINGS.attack.recover, heavy, lethal, resume })),
    ...segment.cues,
  ];
  if (struck.length > 0) cues.push(fx(contact, impactId, attacker, struck, element, outcomesFor(struck, fight, null)));

  const accents: string[] = [];
  if (segment.lethalHero) {
    cues.push(...lethalAccent(segment.lethalHero.side, segment.lethalHero.at));
    accents.push('lethal');
  } else if (heavy) {
    cues.push(at(contact, cue('time.hitStop', { ms: TIMINGS.accents.heavyHitStopMs })), at(contact, cue('camera.shake', { level: 'medium' })));
    accents.push('heavy');
  } else if (struck.length > 0) {
    cues.push(at(contact, cue('time.hitStop', { ms: TIMINGS.accents.hitStopMs })));
  }
  if (segment.reactions > 0) accents.push('chain');

  const lastCommit = segment.commitAt.length > 0 ? segment.lastCommit : contact;
  const duration = Math.max(contact + TIMINGS.attack.recover, segment.end);
  const hold = Math.max(contact + TIMINGS.attack.holdAfterImpact, lastCommit + 0.1);
  return {
    kind: resume ? 'attack.resume' : 'attack',
    duration,
    hold: Math.min(hold, duration),
    commitAt: [...Array<number>(leading).fill(0), ...segment.commitAt],
    cues,
    accents,
  };
}

function dedupe(refs: readonly EntityRef[]): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const r of refs) if (!seen.has(entityKey(r))) seen.set(entityKey(r), r);
  return [...seen.values()];
}

function fightChain(queue: readonly GameEvent[], from: number, attacker: UnitRef, target: TargetRef | null): number {
  if (!target) return 0;
  return chainLength(queue, from, [attacker, target], { attack: true });
}

/** attackDeclared + the fight and everything it sets off (or a held wind-up when interrupted). */
export const attackRule: BeatRule = {
  id: 'attack',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'attackDeclared') return 0;
    const n = fightChain(queue, 1, head.attacker, head.target);
    // No hit yet (a secret springs first): only the declaration, the wind-up holds.
    const struck = queue.slice(1, 1 + n).some((e) => isFightHit(e, head.attacker, head.target));
    return struck ? 1 + n : 1;
  },
  build(events, ctx): BeatSpec {
    const head = events[0] as GameEventOf<'attackDeclared'>;
    const claims = head.attacker.side === 'self' && ctx.expect?.kind === 'attack' && ctx.expect.attackerId === head.attacker.id;
    const chain = events.slice(1);
    const struck = head.target !== null && chain.some((e) => isFightHit(e, head.attacker, head.target));
    if (!struck || !head.target) {
      // Interrupted (a secret springs first) or nothing to hit: wind up and hold the pose.
      const { windup } = attackTimings(head.attacker.side, false);
      const w = TIMINGS.attack.windupHold;
      return {
        kind: 'attack.windup',
        duration: w.duration,
        hold: w.hold,
        commitAt: 0,
        cues: [at(0, cue('unit.attackWindup', { attacker: head.attacker, target: head.target, windup }))],
        opens: [attackCause(head.attacker, head.target, true)],
        claimsOwnAction: claims,
      };
    }
    const spec = strikeBeat(head.attacker, head.target, chain, false, 1, ctx);
    return { ...spec, opens: [attackCause(head.attacker, head.target, false)], claimsOwnAction: claims };
  },
};

function pendingFight(e: GameEvent, ctx: PlanContext): CauseInfo | undefined {
  for (let i = ctx.openCauses.length - 1; i >= 0; i -= 1) {
    const c = ctx.openCauses[i];
    if (c.kind !== 'attack' || !c.attackPending || c.entity.kind !== 'unit') continue;
    if (isFightHit(e, c.entity, c.attackPending.target)) return c;
  }
  return undefined;
}

/** The held wind-up strikes now that the hits arrive (after the interrupting secret). */
export const attackResumeRule: BeatRule = {
  id: 'attackResume',
  match(queue, ctx) {
    const fight = pendingFight(queue[0], ctx);
    if (!fight) return 0;
    return fightChain(queue, 0, fight.entity as UnitRef, fight.attackPending?.target ?? null);
  },
  build(events, ctx): BeatSpec {
    const fight = pendingFight(events[0], ctx) as CauseInfo;
    const attacker = fight.entity as UnitRef;
    const target = fight.attackPending?.target as TargetRef;
    const spec = strikeBeat(attacker, target, events, true, 0, ctx);
    return { ...spec, opens: [attackCause(attacker, target, false)] };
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
