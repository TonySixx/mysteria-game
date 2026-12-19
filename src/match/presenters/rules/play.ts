import { isHiddenCard, type HandCard } from '../../../domain/cards';
import { cardRef, heroRef, unitRef } from '../../../domain/entities';
import type { GameEventOf } from '../../../domain/events';
import type { Rarity } from '../../../domain/types';
import { cardEffects } from '../../../vfx/catalog/cardEffects';
import type { EffectId } from '../../../vfx/types';
import { cue, type SummonTier } from '../../cues';
import type { BeatRule, BeatSpec, PlanContext, TimedCue } from '../../director/planner';
import { at, elementOfCard, fx } from '../compose';
import { TIMINGS } from '../timings';

export function summonTier(rarity: Rarity | null, reason: string): SummonTier {
  if (reason !== 'played') return 'token';
  switch (rarity) {
    case 'legendary':
      return 'legendary';
    case 'epic':
      return 'epic';
    case 'rare':
      return 'rare';
    default:
      return 'common';
  }
}

export const SUMMON_FX: Record<SummonTier, EffectId> = {
  token: 'unit.summon.token',
  common: 'unit.summon',
  rare: 'unit.summon.rare',
  epic: 'unit.summon.epic',
  legendary: 'unit.summon.legendary',
};

function playedAs(card: HandCard): 'unit' | 'spell' | 'secret' {
  return card.type === 'unit' ? 'unit' : card.type === 'secret' ? 'secret' : 'spell';
}

/** True when this cardPlayed confirms the local player's own pending play (card already dropped). */
export function isPendingOwnPlay(e: GameEventOf<'cardPlayed'>, ctx: PlanContext): boolean {
  return e.side === 'self' && ctx.expect?.kind === 'playCard' && ctx.expect.cardId === e.card.instanceId;
}

/**
 * A card is played: cardPlayed [+ its mana payment] [+ the unit landing | the secret being set].
 *
 * - Own card the player just dropped: no reveal, it continues from where it was released.
 * - Own card played otherwise (keyboard, reconnect): a short flight.
 * - Opponent card: it flies to the reveal spot and stays readable (legendaries longer); a
 *   targeted spell shows an arrow to its target before it resolves (TARGETING-PROPOSAL §6.3).
 * - A unit then lands: `unit.summon` at its commit, slam `slamAt` later, rune circle ignites,
 *   ley line pulses from the hero. Rarity adds layers; a legendary gets god-rays, a camera push
 *   and a short slow motion.
 *
 * Spells end here; their `spellCast` (after secrets had their chance) is the next beat.
 */
export const playCardRule: BeatRule = {
  id: 'playCard',
  match(queue) {
    const head = queue[0];
    if (head.type !== 'cardPlayed') return 0;
    let n = 1;
    const mana = queue[n];
    if (mana?.type === 'manaChanged' && mana.side === head.side && mana.reason === 'cardPlayed') n += 1;
    const next = queue[n];
    if (next?.type === 'unitSummoned' && next.reason === 'played' && next.side === head.side && next.unit.instanceId !== null && next.unit.instanceId === head.card.instanceId) n += 1;
    else if (next?.type === 'secretSet' && next.side === head.side) n += 1;
    return n;
  },
  build(events, ctx): BeatSpec {
    const played = events[0] as GameEventOf<'cardPlayed'>;
    const as = playedAs(played.card);
    const pending = isPendingOwnPlay(played, ctx);
    const own = played.side === 'self';
    const face = isHiddenCard(played.card) ? null : played.card;
    const legendary = face?.rarity === 'legendary';
    const element = elementOfCard(face?.name ?? null);

    let revealFor: number;
    if (pending) revealFor = 0;
    else if (own) revealFor = TIMINGS.play.own.duration * 0.6;
    else revealFor = TIMINGS.play.reveal[as] + (legendary && as !== 'secret' ? TIMINGS.play.reveal.legendaryExtra : 0);
    const flightEnd = pending ? TIMINGS.play.pending.duration : own ? TIMINGS.play.own.duration : revealFor;

    const cues: TimedCue[] = [];
    const commitAt: number[] = [];
    const accents: string[] = [];
    const summoned = events.find((e): e is GameEventOf<'unitSummoned'> => e.type === 'unitSummoned');
    const target = played.target ?? null;

    cues.push(
      at(
        0,
        cue('card.play', {
          side: played.side,
          card: played.card,
          handIndex: played.handIndex,
          as,
          fromPending: pending,
          revealFor,
          position: summoned?.position ?? null,
          target,
        }),
      ),
    );

    // The opponent's spell target: arrow from the revealed card before anything resolves. (Own
    // targets were just aimed by the player; random targets show when the effect launches.)
    let aimEnd = 0;
    if (target && !own && as === 'spell' && played.card.instanceId !== null) {
      const aimAt = Math.max(TIMINGS.play.aim.at, revealFor - TIMINGS.play.aim.duration * 0.5);
      const style = played.targetMode === 'random' ? 'random' : 'chosen';
      cues.push(at(aimAt, cue('aim.show', { from: cardRef(played.side, played.card.instanceId), to: target, duration: TIMINGS.play.aim.duration, style, element })));
      aimEnd = aimAt + TIMINGS.play.aim.duration;
    }

    let duration = pending ? TIMINGS.play.pending.duration : own ? TIMINGS.play.own.duration : revealFor + 0.15;
    let hold = pending ? TIMINGS.play.pending.hold : own ? TIMINGS.play.own.hold : Math.max(revealFor, aimEnd);
    let kind = `play.${as}`;

    for (const e of events) {
      switch (e.type) {
        case 'cardPlayed':
          commitAt.push(0);
          break;
        case 'manaChanged':
          commitAt.push(0.05);
          cues.push(at(0.05, cue('mana.change', { side: e.side, delta: e.delta, reason: e.reason, mana: e.mana, maxMana: e.maxMana })));
          break;
        case 'unitSummoned': {
          const tier = summonTier(e.unit.rarity, e.reason);
          const t = TIMINGS.summon[tier];
          const landAt = pending ? 0.02 : flightEnd;
          const slamAt = Math.max(0.06, t.slamAt - (pending ? TIMINGS.summon.pendingSpeedup : 0));
          const unit = unitRef(e.side, e.unit.instanceId as string);
          commitAt.push(landAt);
          cues.push(
            at(
              landAt,
              cue('unit.summon', {
                unit,
                card: e.unit,
                position: e.position,
                legendary: tier === 'legendary',
                tier,
                rarity: e.unit.rarity,
                reason: e.reason,
                source: null,
                fromPending: pending,
                slamAt,
                duration: t.duration,
              }),
            ),
            fx(landAt, SUMMON_FX[tier], null, [unit], element),
            at(landAt, cue('ley.pulse', { from: heroRef(e.side), to: unit, reason: 'summon' })),
            at(landAt + slamAt, cue('rune.ignite', { unit, tier })),
            at(landAt + slamAt, cue('camera.shake', { level: tier === 'legendary' ? 'medium' : 'light' })),
          );
          const special = cardEffects(e.unit.name)?.summon;
          if (special) cues.push(fx(landAt, special, null, [unit], element));
          if (tier === 'legendary') {
            const legend = TIMINGS.summon.legendary;
            cues.push(
              at(landAt, cue('camera.focus', { on: unit, strength: 'strong', duration: legend.focusFor })),
              at(landAt + slamAt, cue('time.slowMotion', { ms: legend.slowMoMs })),
            );
            accents.push('legendary');
          }
          duration = Math.max(duration, landAt + t.duration);
          hold = Math.max(landAt + t.hold, landAt + slamAt);
          kind = `summon.${tier}`;
          break;
        }
        case 'secretSet': {
          const s = TIMINGS.secret.set;
          const time = Math.max(s.commitAt, flightEnd * 0.8);
          commitAt.push(time);
          cues.push(at(time, cue('secret.set', { side: e.side, secretId: e.secret.instanceId, card: isHiddenCard(e.secret) ? null : e.secret })));
          duration = Math.max(duration, time + (s.duration - s.commitAt));
          hold = Math.max(hold, time + (s.hold - s.commitAt));
          kind = 'play.secret';
          break;
        }
        default:
          commitAt.push(commitAt[commitAt.length - 1] ?? 0);
      }
    }

    return { kind, duration: Math.max(duration, hold), hold, commitAt, cues, claimsOwnAction: pending, accents };
  },
};

/** A secret set without its cardPlayed in front (defensive; normally part of `playCard`). */
export const secretSetRule: BeatRule = {
  id: 'secretSet',
  match: (queue) => (queue[0].type === 'secretSet' ? 1 : 0),
  build(events) {
    const e = events[0] as GameEventOf<'secretSet'>;
    const s = TIMINGS.secret.set;
    return {
      kind: 'secretSet',
      duration: s.duration,
      hold: s.hold,
      commitAt: 0,
      cues: [at(0, cue('secret.set', { side: e.side, secretId: e.secret.instanceId, card: isHiddenCard(e.secret) ? null : e.secret }))],
    };
  },
};
