import { cardRef, entityKey, heroRef, sameEntity, type EntityRef, type TargetRef } from '../../../domain/entities';
import { causeEntity, type GameEvent, type GameEventOf, type TargetMode } from '../../../domain/events';
import type { Element, Side } from '../../../domain/types';
import { cardEffects, castEffectFor, heroPowerEffects } from '../../../vfx/catalog/cardEffects';
import type { EffectId } from '../../../vfx/types';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec, CauseInfo, PlanContext, TimedCue } from '../../director/planner';
import { at, chainLength, chainSource, composeChain, elementOfCard, fx, isBoardEffect, isDeathEvent, outcomesFor, spacingFor, uniqueTargets } from '../compose';
import { TIMINGS } from '../timings';

/**
 * Causes (PROTOCOL §5.7): `spellCast`, `heroAbilityUsed`, `secretTriggered`, `triggered`. The beat
 * plays the cause's lead-in (cast, hero gesture, secret reveal, rune pulse), the opponent's aim
 * arrow when a target was picked, launches the effect at the cause's `targets`, and lands the
 * whole chain that follows — effects, the deaths they cause and every reaction to them, up to the
 * next root event — as ONE beat (`composeChain`).
 */

type CauseEvent = GameEventOf<'spellCast'> | GameEventOf<'heroAbilityUsed'> | GameEventOf<'secretTriggered'> | GameEventOf<'triggered'>;

export function isCauseEvent(e: GameEvent): e is CauseEvent {
  return e.type === 'spellCast' || e.type === 'heroAbilityUsed' || e.type === 'secretTriggered' || e.type === 'triggered';
}

interface CauseLook {
  kind: CauseInfo['kind'];
  name: string;
  element: Element;
  /** Where the effect starts (anchor). */
  caster: EntityRef;
  /** Explicit cast effect (card catalog / hero power), else null = element default. */
  castId: EffectId | null;
  side: Side;
  target: TargetRef | null;
  targetMode: TargetMode | null;
}

function lookOf(e: CauseEvent, ctx: PlanContext): CauseLook {
  switch (e.type) {
    case 'spellCast':
      return {
        kind: 'spell',
        name: e.card.name,
        element: elementOfCard(e.card.name),
        caster: e.card.instanceId !== null ? cardRef(e.side, e.card.instanceId) : heroRef(e.side),
        castId: cardEffects(e.card.name)?.cast ?? null,
        side: e.side,
        target: e.target ?? null,
        targetMode: e.targetMode ?? null,
      };
    case 'heroAbilityUsed': {
      const fxs = heroPowerEffects(e.heroId);
      return {
        kind: 'heroPower',
        name: e.abilityName ?? ctx.presented.players[e.side].hero.ability.name,
        element: fxs.element,
        caster: heroRef(e.side),
        castId: fxs.cast ?? null,
        side: e.side,
        target: e.target ?? null,
        targetMode: e.targetMode ?? null,
      };
    }
    case 'secretTriggered':
      return {
        kind: 'secret',
        name: e.secret.name,
        element: elementOfCard(e.secret.name),
        caster: heroRef(e.side),
        castId: cardEffects(e.secret.name)?.cast ?? null,
        side: e.side,
        target: null,
        targetMode: null,
      };
    case 'triggered': {
      const face = ctx.card(e.source.id);
      return {
        kind: 'trigger',
        name: e.name,
        element: e.trigger === 'curse' ? 'shadow' : elementOfCard(face?.name ?? e.name),
        caster: e.source,
        castId: (face && cardEffects(face.name)?.cast) ?? null,
        side: e.source.side,
        target: e.target ?? null,
        targetMode: e.targetMode ?? null,
      };
    }
  }
}

export const causeRule: BeatRule = {
  id: 'cause',
  match(queue) {
    const head = queue[0];
    if (!isCauseEvent(head)) return 0;
    const entity = causeEntity(head);
    if (!entity) return 1;
    return 1 + chainLength(queue, 1, [entity], { heroSide: head.type === 'heroAbilityUsed' ? head.side : undefined });
  },
  build(events, ctx): BeatSpec {
    const head = events[0] as CauseEvent;
    const effects = events.slice(1);
    const look = lookOf(head, ctx);
    const entity = causeEntity(head);
    const cues: TimedCue[] = [];
    const accents: string[] = [];
    let castAt = 0;
    let headCommit = 0;
    let minDuration = 0;
    let minHold = 0;
    const own = look.side === 'self';

    // ── lead-in ────────────────────────────────────────────────────────────────────────────
    switch (head.type) {
      case 'spellCast':
        break;
      case 'heroAbilityUsed':
        cues.push(at(0, cue('hero.ability', { side: head.side, heroId: head.heroId, abilityName: head.abilityName, target: head.target ?? null })));
        castAt = TIMINGS.heroPower.castAt;
        break;
      case 'secretTriggered': {
        const r = TIMINGS.secret.reveal;
        cues.push(
          at(0, cue('secret.reveal', { side: head.side, secretId: head.secret.instanceId, card: head.secret, trigger: head.trigger, triggeredBy: head.triggeredBy, holdFor: r.holdFor })),
          fx(0, 'secret.reveal', null, [heroRef(head.side)], look.element),
          at(0, cue('camera.focus', { on: 'board', strength: 'subtle', duration: r.focusFor })),
          at(r.commitAt, cue('time.slowMotion', { ms: r.slowMoMs, scale: 0.45 })),
        );
        headCommit = r.commitAt;
        castAt = r.castAt;
        minDuration = r.duration;
        minHold = r.hold;
        accents.push('secret');
        break;
      }
      case 'triggered':
        cues.push(at(0, cue('unit.trigger', { unit: head.source, trigger: head.trigger, name: head.name })), fx(0, 'trigger.pulse', null, [head.source], look.element));
        castAt = TIMINGS.trigger.castAt;
        minDuration = TIMINGS.trigger.pulse + 0.2;
        minHold = TIMINGS.trigger.pulse;
        break;
    }

    // ── where it goes: the opponent's pick gets an arrow first (spells got theirs when revealed)
    if (look.target && head.type !== 'spellCast' && (!own || look.targetMode === 'random')) {
      const style = look.targetMode === 'random' ? 'random' : 'chosen';
      cues.push(at(castAt, cue('aim.show', { from: look.caster, to: look.target, duration: TIMINGS.play.aim.duration, style, element: look.element })));
      castAt += TIMINGS.play.aim.duration * 0.8;
    }

    // ── launch ─────────────────────────────────────────────────────────────────────────────
    const listed = head.targets ?? [];
    const ownEffects = entity ? effects.filter((e) => sameEntity(chainSource(e), entity)) : [];
    const targets = dedupe([...listed, ...uniqueTargets(ownEffects)]);
    const aimed = targets.filter((t) => !sameEntity(t, look.caster));
    const boardEffects = ownEffects.filter(isBoardEffect);
    const sequential = spacingFor(boardEffects, null) === 'sequential';
    const covered = new Set<string>();
    let effectId: EffectId | null = null;
    let perHit: { effectId: EffectId; lead: number; source: EntityRef | null } | null = null;
    let start = castAt;

    if (aimed.length > 0 && boardEffects.some((e) => aimed.some((t) => entityKey(t) === entityKeyOfTarget(e)))) {
      effectId = look.castId ?? (head.type === 'triggered' ? `projectile.${look.element}` : castEffectFor(look.name, look.element));
      const timing = ctx.effectTiming(effectId);
      if (sequential) {
        // The same target is hit again (Magic Arrows…): one projectile per hit, one after another.
        perHit = { effectId, lead: timing.impactAt, source: look.caster };
      } else {
        cues.push(fx(castAt, effectId, look.caster, aimed, look.element, outcomesFor(aimed, ownEffects, entity)));
        for (const t of aimed) covered.add(entityKey(t));
      }
      start = castAt + timing.impactAt;
      minDuration = Math.max(minDuration, castAt + timing.duration);
    } else if (ownEffects.length > 0) {
      // Nothing to fly at (draw, summon, mana, a buff on itself): a flourish at the caster.
      if (head.type !== 'triggered') {
        effectId = `cast.${look.element}`;
        cues.push(fx(castAt, effectId, look.caster, [look.caster], look.element));
        start = castAt + TIMINGS.cast.noTargetLead;
      } else {
        start = TIMINGS.trigger.selfDelay;
      }
    } else if (effects.length > 0 && effects.every(isDeathEvent)) {
      start = castAt + 0.05;
    }

    const segment = composeChain(
      effects,
      {
        start,
        outer: entity ? [entity] : [],
        spacing: sequential ? 'sequential' : 'area',
        element: look.element,
        covered,
        perHit,
        impactEffectId: `impact.${look.element}`,
        heroSide: head.type === 'heroAbilityUsed' ? head.side : undefined,
      },
      ctx,
    );
    cues.push(...segment.cues);
    if (segment.damageTargets >= 3) accents.push('aoe');
    if (segment.lethalHero) accents.push('lethal');
    if (segment.reactions > 0) accents.push('chain');

    const lastCommit = segment.lastCommit;
    const duration = Math.max(minDuration, segment.end, lastCommit + 0.3, headCommit);
    const hold = Math.max(minHold, effects.length > 0 ? lastCommit + TIMINGS.cascade.holdPad : castAt + 0.2, headCommit);
    const opens: CauseInfo[] = entity ? [{ key: entityKey(entity), entity, kind: look.kind, name: look.name, element: look.element, effectId, targets }] : [];
    const claims = head.type === 'heroAbilityUsed' && head.side === 'self' && ctx.expect?.kind === 'heroPower';

    return {
      kind: look.kind,
      duration,
      hold: Math.min(hold, duration),
      commitAt: [headCommit, ...segment.commitAt],
      cues,
      opens,
      claimsOwnAction: claims,
      accents,
    };
  },
};

function entityKeyOfTarget(e: GameEvent): string | null {
  switch (e.type) {
    case 'damage':
    case 'heal':
      return entityKey(e.target);
    case 'divineShieldBroken':
    case 'statsChanged':
    case 'keywordGained':
    case 'keywordLost':
    case 'unitTransformed':
    case 'unitReturnedToHand':
    case 'controlChanged':
      return entityKey(e.unit);
    default:
      return null;
  }
}

function dedupe(refs: readonly EntityRef[]): EntityRef[] {
  const seen = new Map<string, EntityRef>();
  for (const r of refs) if (!seen.has(entityKey(r))) seen.set(entityKey(r), r);
  return [...seen.values()];
}

/**
 * Effects of a cause that arrive after something outside its chain came between (defensive: with
 * chains running to the next root event this is rare). The cast already flew: short impacts.
 */
export const continuationRule: BeatRule = {
  id: 'continuation',
  match(queue, ctx) {
    const head = queue[0];
    if (isDeathEvent(head) || head.type === 'triggered') return 0;
    const source = chainSource(head);
    const open = source ? ctx.cause(source) : undefined;
    if (!open || open.kind === 'attack') return 0;
    return chainLength(queue, 0, [open.entity], { heroSide: open.entity.kind === 'hero' ? open.entity.side : undefined });
  },
  build(events, ctx): BeatSpec {
    const open = ctx.cause(chainSource(events[0])) as CauseInfo;
    const sequential = spacingFor(events, open.entity) === 'sequential' || open.targets.length <= 1;
    const segment = composeChain(
      events,
      {
        start: TIMINGS.standaloneEffect.start,
        outer: [open.entity],
        spacing: sequential ? 'sequential' : 'area',
        element: open.element,
        impactEffectId: `impact.${open.element}`,
        heroSide: open.entity.kind === 'hero' ? open.entity.side : undefined,
      },
      ctx,
    );
    return {
      kind: 'continuation',
      duration: Math.max(segment.end, segment.lastCommit + 0.3),
      hold: segment.lastCommit + TIMINGS.cascade.holdPad,
      commitAt: segment.commitAt,
      cues: segment.cues,
      accents: segment.lethalHero ? ['lethal'] : [],
    };
  },
};
