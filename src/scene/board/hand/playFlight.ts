import type { CardPose } from './handFan';
import { TIMINGS } from '../../../match/presenters/timings';

/** What the played card does after its reveal. */
export type FlightExit = 'slot' | 'dissolve' | 'secret';

/**
 * A played card's schedule in cue seconds (multiply real time by the cue's rate), read off the
 * play presenter (presenters/rules/play.ts) so the effects start where the card ends:
 * - unit: lands on its slot exactly when `unit.summon` drops the token (`landAt` = flightEnd);
 * - spell: dissolves when the play beat lets the cast start (its `hold`: after the reveal and the
 *   opponent's aim arrow, which leaves from the card), so the effect leaves from the card;
 * - secret: reaches the secret zone face down when `secret.set` shows it.
 */
export interface FlightPlan {
  /** Hand → reveal spot (0 = it starts where the player dropped it). */
  flyIn: number;
  /** The reveal ends and the exit starts. */
  exitAt: number;
  /** The card is gone (landed, dissolved, set). */
  end: number;
  exit: FlightExit;
  /** Goes to the reveal spot (false: own card the player dropped, it leaves from where it is). */
  reveal: boolean;
}

export interface PlayCueLike {
  side: 'self' | 'opponent';
  as: 'unit' | 'spell' | 'secret';
  fromPending: boolean;
  revealFor: number;
  target: unknown;
}

const FLY_IN = 0.26;
const LAND_S = 0.2;
export const DISSOLVE_S = 0.24;
const SET_S = 0.24;

/** The play beat's `hold` for a spell (play.ts): the next beat (its cast) starts there. */
export function spellCastAt(cue: PlayCueLike): number {
  if (cue.fromPending) return TIMINGS.play.pending.hold;
  if (cue.side === 'self') return TIMINGS.play.own.hold;
  let hold = cue.revealFor;
  if (cue.target) {
    const aim = TIMINGS.play.aim;
    hold = Math.max(hold, Math.max(aim.at, cue.revealFor - aim.duration * 0.5) + aim.duration);
  }
  return hold;
}

/** `secret.set` time of the play beat (play.ts). */
export function secretSetAt(cue: PlayCueLike): number {
  const flightEnd = cue.fromPending ? TIMINGS.play.pending.duration : cue.side === 'self' ? TIMINGS.play.own.duration : cue.revealFor;
  return Math.max(TIMINGS.secret.set.commitAt, flightEnd * 0.8);
}

export function flightPlan(cue: PlayCueLike): FlightPlan | null {
  const own = cue.side === 'self';
  if (cue.fromPending) {
    // The dropped unit becomes its token at once (`unit.summon` at 0.02): nothing to fly.
    if (cue.as === 'unit') return null;
    if (cue.as === 'secret') {
      const setAt = secretSetAt(cue);
      return { flyIn: 0, exitAt: Math.max(0, setAt - SET_S), end: setAt, exit: 'secret', reveal: false };
    }
    // A dropped spell pauses where it was released (the cast leaves from it), then dissolves.
    const castAt = spellCastAt(cue);
    return { flyIn: 0, exitAt: castAt, end: castAt + DISSOLVE_S, exit: 'dissolve', reveal: false };
  }
  const flightEnd = own ? TIMINGS.play.own.duration : cue.revealFor;
  const flyIn = Math.min(FLY_IN, flightEnd * 0.45);
  if (cue.as === 'unit') return { flyIn, exitAt: Math.max(flyIn, flightEnd - LAND_S), end: flightEnd, exit: 'slot', reveal: true };
  if (cue.as === 'secret') {
    const setAt = secretSetAt(cue);
    return { flyIn, exitAt: Math.max(flyIn, setAt - SET_S), end: setAt, exit: 'secret', reveal: true };
  }
  const castAt = Math.max(flyIn, spellCastAt(cue));
  return { flyIn, exitAt: castAt, end: castAt + DISSOLVE_S, exit: 'dissolve', reveal: true };
}

export interface FlightFrame {
  pose: CardPose;
  /** 0 face up … 1 turned away (the back shows). */
  flip: number;
  /** Extra scale of the card (dissolve: swells a little, then collapses to nothing). */
  scale: number;
}

/** A frame record to reuse (no per-frame allocation). */
export function newFlightFrame(): FlightFrame {
  return { pose: { x: 0, y: 0, roll: 0, h: 0, z: 0 }, flip: 0, scale: 1 };
}

/**
 * The card at cue time `t`, written into `out`. `from`: where it left (hand pose); `reveal`: the
 * reveal spot; `to`: where the exit goes (slot / secret zone; ignored by a dissolve);
 * `faceDown`: a hidden card never turns up; `turnUp`: an opponent card comes out of their hand
 * face down and turns over on the way; `cut`: reduced motion — no travel, the card stands at
 * its reveal spot until its exit time, then it is gone.
 */
export function flightFrame(plan: FlightPlan, t: number, from: CardPose, reveal: CardPose, to: CardPose, faceDown: boolean, turnUp: boolean, cut: boolean, out: FlightFrame): FlightFrame {
  const shown = plan.reveal ? reveal : from;
  out.flip = faceDown ? 1 : 0;
  out.scale = 1;
  if (cut) {
    copyPose(out.pose, shown);
    if (t >= plan.exitAt) out.scale = 0;
    return out;
  }
  if (t < plan.flyIn) {
    const k = ease(t / plan.flyIn);
    lerpPose(from, shown, k, out.pose);
    if (turnUp && !faceDown) out.flip = 1 - k;
  } else if (t < plan.exitAt) {
    copyPose(out.pose, shown);
  } else {
    const span = Math.max(0.001, plan.end - plan.exitAt);
    const k = Math.min(1, (t - plan.exitAt) / span);
    if (plan.exit === 'dissolve') {
      copyPose(out.pose, shown);
      out.scale = k < 0.35 ? 1 + 0.08 * (k / 0.35) : 1.08 * (1 - ease((k - 0.35) / 0.65));
    } else {
      const e = ease(k);
      lerpPose(shown, to, e, out.pose);
      if (plan.exit === 'secret') out.flip = Math.max(out.flip, e);
    }
  }
  return out;
}

export function copyPose(out: CardPose, p: CardPose): CardPose {
  out.x = p.x;
  out.y = p.y;
  out.roll = p.roll;
  out.h = p.h;
  out.z = p.z;
  return out;
}

export function lerpPose(a: CardPose, b: CardPose, k: number, out: CardPose): CardPose {
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.roll = a.roll + (b.roll - a.roll) * k;
  out.h = a.h + (b.h - a.h) * k;
  out.z = a.z + (b.z - a.z) * k;
  return out;
}

function ease(k: number): number {
  const x = Math.max(0, Math.min(1, k));
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
