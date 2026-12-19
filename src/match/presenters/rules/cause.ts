import { cardRef, entityKey, heroRef, sameEntity, type EntityRef, type TargetRef } from '../../../domain/entities';
import { causeEntity, type GameEvent, type GameEventOf } from '../../../domain/events';
import type { Element, Side } from '../../../domain/types';
import { cardEffects, castEffectFor, heroPowerEffects } from '../../../vfx/catalog/cardEffects';
import type { EffectId } from '../../../vfx/types';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec, CauseInfo, PlanContext, TimedCue } from '../../director/planner';
import { at, composeSegment, elementOfCard, fromSource, fx, isDeathEvent, outcomesFor, segmentLength, sfx, spacingFor, uniqueTargets } from '../compose';
import { TIMINGS } from '../timings';

/**
 * Causes (PROTOCOL §5.7): `spellCast`, `heroAbilityUsed`, `secretTriggered`, `triggered`. Each
 * beat plays the cause's lead-in (cast circle, hero gesture, secret reveal, rune pulse), shows a
 * chosen target with an arrow when the opponent picked it, launches its effect at the cause's
 * `targets`, and lands the effect events that follow (hits, heals, buffs, summons, draws… and the
 * deaths they cause) on the effect's impact. The segment stops at the next cause: with area
 * spells resolving unit by unit, a death's on-death `triggered` interrupts the hits; the
 * remaining hits are then a continuation beat of the still-open cause (`continuationRule`).
 */

type CauseEvent = GameEventOf<'spellCast'> | GameEventOf<'heroAbilityUsed'> | GameEventOf<'secretTriggered'> | GameEventOf<'triggered'>;

function isCause(e: GameEvent): e is CauseEvent {
  return e.type === 'spellCast' || e.type === 'heroAbilityUsed' || e.type === 'secretTriggered' || e.type === 'triggered';
}

/** Effect events of `cause` (and the deaths they cause), from index `from`. */
export function causeSegmentLength(queue: readonly GameEvent[], from: number, cause: EntityRef | null, side: Side | null): number {
  const bySource = fromSource(cause);
  return segmentLength(queue, from, (e) => {
    if (e.type === 'spellCountered') return sameEntity(e.by, cause);
    if (e.type === 'manaChanged' && e.reason === 'heroAbility' && side !== null && e.side === side && cause?.kind === 'hero') return true;
    return cause !== null && bySource(e);
  });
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
  /** Player-chosen target, when the event says so. */
  chosen: TargetRef | null;
  /** Whether the cause's targets were picked by chance (dice-style aim). */
  random: boolean;
}

function lookOf(e: CauseEvent, ctx: PlanContext): CauseLook {
  switch (e.type) {
    case 'spellCast': {
      const fxs = cardEffects(e.card.name);
      return {
        kind: 'spell',
        name: e.card.name,
        element: elementOfCard(e.card.name),
        caster: e.card.instanceId !== null ? cardRef(e.side, e.card.instanceId) : heroRef(e.side),
        castId: fxs?.cast ?? null,
        side: e.side,
        chosen: e.target ?? null,
        random: false,
      };
    }
    case 'heroAbilityUsed': {
      const fxs = heroPowerEffects(e.heroId);
      return {
        kind: 'heroPower',
        name: e.abilityName ?? ctx.presented.players[e.side].hero.ability.name,
        element: fxs.element,
        caster: heroRef(e.side),
        castId: fxs.cast ?? null,
        side: e.side,
        chosen: e.target ?? null,
        random: false,
      };
    }
    case 'secretTriggered': {
      const fxs = cardEffects(e.secret.name);
      return {
        kind: 'secret',
        name: e.secret.name,
        element: elementOfCard(e.secret.name),
        caster: heroRef(e.side),
        castId: fxs?.cast ?? null,
        side: e.side,
        chosen: null,
        random: false,
      };
    }
    case 'triggered': {
      const face = ctx.card(e.source.id);
      const fxs = face ? cardEffects(face.name) : undefined;
      return {
        kind: 'trigger',
        name: e.name,
        element: e.trigger === 'curse' ? 'shadow' : elementOfCard(face?.name ?? e.name),
        caster: e.source,
        castId: fxs?.cast ?? null,
        side: e.source.side,
        chosen: e.target ?? null,
        random: false,
      };
    }
  }
}

function causeTargets(e: CauseEvent, effects: readonly GameEvent[]): EntityRef[] {
  const listed = e.type === 'spellCast' || e.type === 'heroAbilityUsed' || e.type === 'secretTriggered' || e.type === 'triggered' ? (e.targets ?? []) : [];
  const seen = new Map<string, EntityRef>();
  for (const t of [...listed, ...uniqueTargets(effects)]) seen.set(entityKey(t), t);
  return [...seen.values()];
}

/** Events that land "on the board" and deserve a projectile/beam from the caster. */
const BOARD_EFFECTS: ReadonlySet<GameEvent['type']> = new Set<GameEvent['type']>([
  'damage',
  'heal',
  'divineShieldBroken',
  'statsChanged',
  'keywordGained',
  'keywordLost',
  'unitTransformed',
  'unitReturnedToHand',
  'controlChanged',
  'heroHealthSwapped',
]);

export const causeRule: BeatRule = {
  id: 'cause',
  match(queue) {
    const head = queue[0];
    if (!isCause(head)) return 0;
    const entity = causeEntity(head);
    const side = head.type === 'triggered' ? head.source.side : head.side;
    return 1 + causeSegmentLength(queue, 1, entity, side);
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

    // ── lead-in per cause kind ─────────────────────────────────────────────────────────────
    switch (head.type) {
      case 'spellCast':
        cues.push(sfx(0, 'card.play.spell', look.caster));
        break;
      case 'heroAbilityUsed':
        cues.push(at(0, cue('hero.ability', { side: head.side, heroId: head.heroId, abilityName: head.abilityName, target: head.target ?? null })), sfx(0, 'hero.ability', heroRef(head.side)));
        castAt = TIMINGS.heroPower.castAt;
        break;
      case 'secretTriggered': {
        const r = TIMINGS.secret.reveal;
        cues.push(
          at(0, cue('secret.reveal', { side: head.side, secretId: head.secret.instanceId, card: head.secret, trigger: head.trigger, triggeredBy: head.triggeredBy, holdFor: r.holdFor })),
          sfx(0, 'secret.reveal'),
          fx(0, 'secret.reveal', null, [heroRef(head.side)], look.element),
          at(r.commitAt, cue('time.slowMotion', { ms: r.slowMoMs, scale: 0.45 })),
          at(0, cue('camera.focus', { on: 'board', strength: 'subtle', duration: r.focusFor })),
        );
        headCommit = r.commitAt;
        castAt = r.castAt;
        minDuration = r.duration;
        minHold = r.hold;
        accents.push('secret');
        break;
      }
      case 'triggered':
        cues.push(
          at(0, cue('unit.trigger', { unit: head.source, trigger: head.trigger, name: head.name })),
          fx(0, 'trigger.pulse', null, [head.source], look.element),
          sfx(0, 'unit.trigger', head.source),
        );
        castAt = TIMINGS.trigger.castAt;
        minDuration = TIMINGS.trigger.pulse + 0.2;
        minHold = TIMINGS.trigger.pulse;
        break;
    }

    // ── a target the opponent chose: show the arrow first (TARGETING-PROPOSAL §6.3) ──────────
    // (spells already got their arrow from the revealed card in the play beat)
    if (look.chosen && !own && head.type !== 'spellCast') {
      cues.push(at(castAt, cue('aim.show', { from: look.caster, to: look.chosen, duration: TIMINGS.play.aim.duration, style: 'chosen', element: look.element })));
      castAt += TIMINGS.play.aim.duration * 0.8;
    }

    // ── launch the effect ──────────────────────────────────────────────────────────────────
    const targets = causeTargets(head, effects);
    const boardEffects = effects.filter((e) => BOARD_EFFECTS.has(e.type));
    const aimed = targets.filter((t) => !sameEntity(t, look.caster));
    const sequential = spacingFor(boardEffects, false) === 'sequential';
    let start: number;
    let effectId: EffectId | null = null;
    const covered = new Set<string>();
    let perHit: { effectId: EffectId; lead: number; source: EntityRef | null } | null = null;

    if (aimed.length > 0 && boardEffects.length > 0) {
      effectId = look.castId ?? castEffectFor(look.name, look.element);
      if (head.type === 'triggered' && !look.castId) effectId = `projectile.${look.element}`;
      const timing = ctx.effectTiming(effectId);
      if (sequential) {
        // Same target hit again (Magic Arrows…): one projectile per hit, one after another.
        perHit = { effectId, lead: timing.impactAt, source: look.caster };
        start = castAt + timing.impactAt;
      } else {
        cues.push(fx(castAt, effectId, look.caster, aimed, look.element, outcomesFor(aimed, effects)));
        for (const t of aimed) covered.add(entityKey(t));
        start = castAt + timing.impactAt;
      }
      minDuration = Math.max(minDuration, castAt + timing.duration);
    } else if (effects.length > 0 && !effects.every(isDeathEvent)) {
      // Nothing to fly at (draw, summon, mana, self-buff): a flourish at the caster.
      const selfOnly = aimed.length === 0 && targets.length > 0;
      if (!selfOnly && head.type !== 'triggered') {
        effectId = `cast.${look.element}`;
        cues.push(fx(castAt, effectId, look.caster, [look.caster], look.element));
      }
      start = castAt + (head.type === 'triggered' ? TIMINGS.trigger.pulse - TIMINGS.trigger.castAt : TIMINGS.cast.noTargetLead);
    } else {
      start = castAt;
    }

    const segment = composeSegment(
      effects,
      {
        start,
        spacing: sequential ? 'sequential' : 'area',
        element: look.element,
        covered,
        perHit,
        impactEffectId: perHit ? null : `impact.${look.element}`,
      },
      ctx,
    );
    cues.push(...segment.cues);
    if (segment.damageTargets >= 3) accents.push('aoe');
    if (segment.lethalHero) accents.push('lethal');

    const lastCommit = segment.lastCommit;
    const duration = Math.max(minDuration, segment.end, lastCommit + 0.3);
    const hold = Math.max(minHold, effects.length > 0 ? lastCommit + TIMINGS.cascade.holdPad : castAt + 0.2, headCommit);

    const opens: CauseInfo[] = entity
      ? [{ key: entityKey(entity), entity, kind: look.kind, name: look.name, element: look.element, effectId, targets }]
      : [];
    const expect = ctx.expect;
    const claims = head.type === 'heroAbilityUsed' && head.side === 'self' && expect?.kind === 'heroPower';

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

/**
 * The rest of a cause's effects after something interrupted them (an on-death ability between
 * area hits, Spirit Healer…). The cast already flew; the remaining targets get a short impact.
 */
export const continuationRule: BeatRule = {
  id: 'continuation',
  match(queue, ctx) {
    const head = queue[0];
    if (isDeathEvent(head)) return 0;
    const source = 'source' in head ? head.source : head.type === 'spellCountered' ? head.by : null;
    const open = source ? ctx.cause(source) : undefined;
    if (!open || open.kind === 'attack') return 0;
    const side = open.entity.kind === 'hero' ? open.entity.side : null;
    return causeSegmentLength(queue, 0, open.entity, side);
  },
  build(events, ctx): BeatSpec {
    const head = events[0];
    const source = 'source' in head ? head.source : head.type === 'spellCountered' ? head.by : null;
    const open = ctx.cause(source) as CauseInfo;
    const sequential = spacingFor(events, false) === 'sequential' || open.targets.length <= 1;
    const segment = composeSegment(
      events,
      { start: TIMINGS.standaloneEffect.start, spacing: sequential ? 'sequential' : 'area', element: open.element, impactEffectId: `impact.${open.element}` },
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
