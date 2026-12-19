/**
 * Pure timeline of the pack opening (no three.js objects, no React). The scene stamps what the
 * player asked for on its own clock (`ChoreoLog`); everything on screen at time `t` — tome pose,
 * card flights and flips, rarity light, card-back drop — and every sound cue or milestone due
 * by then is a function of that log. Seconds are scene seconds (the clock already runs at the
 * animation-speed setting).
 */
import type { Rarity } from '../../domain/types';
import { cardProgressAt, OPEN_TIMELINE, packPoseAt, type PackOpenPose } from '../backdrops/pack/packRuntime';
import type { SceneCue, SceneMilestone } from './types';

/** All cards have reached their slots (s after the tap). */
export const SETTLE_AT = OPEN_TIMELINE.cards[1];
/** Covers burst open (s after the tap): the burst sound. */
export const BURST_AT = OPEN_TIMELINE.covers[0];

/**
 * Flip per rarity: `wait` = anticipation before the turn (legendary: glow through the back,
 * the card lifts and trembles), `turn` = the turn itself, `light` = peak of its light.
 */
export const FLIP: Record<Rarity, { wait: number; turn: number; light: number }> = {
  common: { wait: 0, turn: 0.42, light: 0.5 },
  uncommon: { wait: 0, turn: 0.45, light: 0.55 },
  rare: { wait: 0.12, turn: 0.6, light: 0.8 },
  epic: { wait: 0.4, turn: 0.75, light: 0.95 },
  legendary: { wait: 1.2, turn: 1.15, light: 1 },
};
/** Reduced motion: a short, flat turn with no anticipation. */
export const REDUCED_FLIP = { wait: 0, turn: 0.28 };
/** Gap between cards turned by "Reveal all" (the best, centre card last). */
export const STAGGER = 0.34;
/** Light keeps this share of its peak once the card is shown. */
export const LIGHT_REST = 0.55;
/** Card-back drop: rise to the front, hold, settle at slot 3 (s). */
export const BACK = { rise: 0.9, hold: 2.4, settle: 0.6 } as const;

export interface ChoreoLog {
  /** Scene time of the tap / finished tear; null while sealed. */
  openAt: number | null;
  /** Per slot: when its flip starts (after the anticipation `wait`); null = face down. */
  flipAt: (number | null)[];
  /** Phase became `backDrop`. */
  backAt: number | null;
  /** Phase left `backDrop` (the drop settles from here). */
  backDoneAt: number | null;
  /** Skip / restore: everything in its end pose, no cues. */
  skipped: boolean;
}

export const emptyLog = (n: number): ChoreoLog => ({ openAt: null, flipAt: Array.from({ length: n }, () => null), backAt: null, backDoneAt: null, skipped: false });

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
};
const easeOut = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

const flipTiming = (rarity: Rarity, reduced: boolean) => (reduced ? { ...REDUCED_FLIP, light: FLIP[rarity].light } : FLIP[rarity]);

/** When card `i` of `n` reaches its slot (s after the tap). */
export function arrivalAt(i: number, n: number, reduced = false): number {
  if (reduced) return 0.3 + i * 0.08;
  const [a, b] = OPEN_TIMELINE.cards;
  const span = b - a;
  return a + (i / Math.max(1, n)) * span * 0.35 + span * 0.65;
}

/** The time the opening is settled (cards in their slots), relative to the tap. */
export const settleAt = (reduced: boolean) => (reduced ? 0.6 : SETTLE_AT);

/**
 * Stamps newly revealed cards. Cards revealed together ("Reveal all") are staggered left to
 * right with the centre (best) card last; nothing turns before it has reached its slot.
 */
export function stampFlips(log: ChoreoLog, revealed: readonly boolean[], now: number, reduced = false): ChoreoLog {
  const fresh = revealed.map((r, i) => (r && log.flipAt[i] === null ? i : -1)).filter((i) => i >= 0);
  if (fresh.length === 0 || log.openAt === null) return log;
  const flipAt = log.flipAt.slice();
  const n = revealed.length;
  // left to right, the centre (slot 0, always the best card) last
  fresh.sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  const openAt = log.openAt;
  if (fresh.length === 1) {
    const i = fresh[0];
    flipAt[i] = Math.max(now, openAt + arrivalAt(i, n, reduced));
    return { ...log, flipAt };
  }
  // together: after the opening has settled and after any turn already under way
  const pending = flipAt.filter((f): f is number => f !== null && f > now);
  const gap = reduced ? 0.12 : STAGGER;
  const base = Math.max(now, openAt + settleAt(reduced), pending.length ? Math.max(...pending) + gap : -Infinity);
  fresh.forEach((i, k) => {
    flipAt[i] = base + k * gap;
  });
  return { ...log, flipAt };
}

export interface CardPose {
  /** Out of the tome. */
  shown: boolean;
  /** 0 at the tome's mouth … 1 in the slot. */
  travel: number;
  /** Extra height of the flight arc (m). */
  arc: number;
  /** Share of the slot scale. */
  scale: number;
  /** 0 face down … 1 face up. */
  flip: number;
  /** Anticipation lift toward the camera (m). */
  lift: number;
  /** Anticipation tremble amplitude (rad). */
  tremble: number;
  /** Rarity light 0..1 (glow, pillar, burst for slot 0). */
  light: number;
  /** Glow leaking through the back before the turn (legendary / epic anticipation). */
  anticipation: number;
  /** The face is (at least half) visible. */
  faceUp: boolean;
  /** Seconds since the face became visible (−1 before). */
  sinceFace: number;
}

export interface StagePose {
  pack: PackOpenPose;
  cards: CardPose[];
  /** RevealFx strengths. */
  tome: number;
  ribbons: number;
  /** Camera push (legendary moment), 0..1. */
  push: number;
  back: { shown: boolean; rise: number; settle: number; light: number };
  /** The two decorative face-down backs flanking the trio (slots 3 and 4, pack-opening.png). */
  decor: DecorPose[];
  /**
   * Camera close on the sealed tome, 0..1 (PackStage `focus`; the scene applies it on phones):
   * 1 while sealed, eased to the full shot as the covers burst; reduced motion cuts at the tap.
   */
  focus: number;
}

export interface DecorPose {
  shown: boolean;
  travel: number;
  arc: number;
  scale: number;
}

const SEALED_PACK: PackOpenPose = { shake: 0, seal: 0, covers: 0, ribbons: 0, glow: 0, time: 0 };

export interface PoseInput {
  rarities: readonly Rarity[];
  hasBack: boolean;
  reduced: boolean;
  /** Tear-drag progress while sealed (0..1). */
  tear: number;
}

function cardPose(log: ChoreoLog, i: number, t: number, input: PoseInput): CardPose {
  const rarity = input.rarities[i];
  const timing = flipTiming(rarity, input.reduced);
  if (log.skipped) {
    const faceUp = log.flipAt[i] !== null || log.skipped;
    return { shown: true, travel: 1, arc: 0, scale: 1, flip: faceUp ? 1 : 0, lift: 0, tremble: 0, light: faceUp ? timing.light * LIGHT_REST : 0, anticipation: 0, faceUp, sinceFace: 10 };
  }
  if (log.openAt === null) return { shown: false, travel: 0, arc: 0, scale: 0, flip: 0, lift: 0, tremble: 0, light: 0, anticipation: 0, faceUp: false, sinceFace: -1 };
  const tt = t - log.openAt;
  const n = input.rarities.length;
  let travel: number;
  let scale: number;
  let arc = 0;
  if (input.reduced) {
    const k = clamp01((tt - arrivalAt(i, n, true) + 0.25) / 0.25);
    travel = 1;
    scale = k;
  } else {
    const p = cardProgressAt(tt, i, n);
    travel = easeOut(p);
    scale = 0.35 + 0.65 * travel;
    arc = Math.sin(Math.PI * travel) * 1.2;
    if (p <= 0) scale = 0;
  }
  const start = log.flipAt[i];
  let flip = 0;
  let lift = 0;
  let tremble = 0;
  let anticipation = 0;
  let light = 0;
  let sinceFace = -1;
  if (start !== null && t >= start) {
    const intoWait = t - start;
    const intoTurn = intoWait - timing.wait;
    if (timing.wait > 0 && intoTurn < 0) {
      const w = smooth(intoWait / timing.wait);
      anticipation = w;
      lift = (rarity === 'legendary' ? 0.45 : 0.18) * w;
      tremble = (rarity === 'legendary' ? 0.05 : 0.025) * w;
    } else {
      const k = clamp01(intoTurn / timing.turn);
      flip = rarity === 'legendary' && !input.reduced ? smooth(k) : easeOut(k);
      const settleLift = rarity === 'legendary' ? 0.45 : rarity === 'epic' ? 0.18 : 0;
      lift = input.reduced ? 0 : settleLift * (1 - smooth(k));
      anticipation = timing.wait > 0 ? 1 - k : 0;
    }
    const faceTime = start + timing.wait + timing.turn * 0.5;
    if (t >= faceTime) {
      sinceFace = t - faceTime;
      // a peak that settles to LIGHT_REST; reduced motion: no flash, a soft ramp to the rest level
      light = input.reduced ? timing.light * LIGHT_REST * clamp01(sinceFace / 0.3) : timing.light * (LIGHT_REST + (1 - LIGHT_REST) * Math.exp(-sinceFace * 0.9) * clamp01(sinceFace / 0.12));
    } else if (anticipation > 0) light = 0.25 * anticipation * timing.light;
  }
  return { shown: scale > 0, travel, arc, scale, flip, lift, tremble, light, anticipation, faceUp: flip >= 0.5, sinceFace };
}

/** Decorative back `k` (0 = left, 1 = right): flies out right after the cards. */
function decorPose(log: ChoreoLog, k: number, t: number, input: PoseInput): DecorPose {
  if (log.skipped) return { shown: true, travel: 1, arc: 0, scale: 1 };
  if (log.openAt === null) return { shown: false, travel: 0, arc: 0, scale: 0 };
  const tt = t - log.openAt;
  const n = input.rarities.length;
  if (input.reduced) {
    const s = clamp01((tt - arrivalAt(n + k, n, true) + 0.25) / 0.25);
    return { shown: s > 0, travel: 1, arc: 0, scale: s };
  }
  const p = cardProgressAt(tt, n + k, n + 2);
  const travel = easeOut(p);
  return { shown: p > 0, travel, arc: Math.sin(Math.PI * travel) * 0.8, scale: p > 0 ? 0.35 + 0.65 * travel : 0 };
}

export function stagePose(log: ChoreoLog, t: number, input: PoseInput): StagePose {
  const n = input.rarities.length;
  const cards = Array.from({ length: n }, (_, i) => cardPose(log, i, t, input));
  let pack: PackOpenPose;
  let tome = 0;
  let ribbons = 0;
  if (log.skipped) {
    pack = { ...packPoseAt(8), seal: 1, time: t };
    tome = 0.6;
    ribbons = 1;
  } else if (log.openAt === null) {
    const k = clamp01(input.tear);
    pack = { ...SEALED_PACK, shake: input.reduced ? 0 : k * 0.55, seal: k * 0.45, glow: k * 0.35, time: t };
  } else {
    const tt = t - log.openAt;
    pack = packPoseAt(input.reduced ? Math.max(tt, 0) * 3 + 0.9 : tt);
    if (input.reduced) pack = { ...pack, shake: 0 };
    tome = clamp01((tt - (input.reduced ? 0 : 1.0)) / 0.6) * (1 - 0.4 * clamp01((tt - (input.reduced ? 0.6 : 3.0)) / 1.0));
    ribbons = input.reduced ? 0 : clamp01((tt - 1.3) / 0.9);
  }
  // legendary moment: push in during the anticipation and the turn, ease back to a slight hold
  let push = 0;
  if (!input.reduced && !log.skipped) {
    cards.forEach((c, i) => {
      if (input.rarities[i] !== 'legendary') return;
      const p = c.sinceFace >= 0 ? 0.2 + 0.4 * Math.exp(-c.sinceFace * 0.8) : 0.6 * c.anticipation;
      push = Math.max(push, p);
    });
  }
  let back = { shown: false, rise: 0, settle: 0, light: 0 };
  if (input.hasBack) {
    if (log.skipped) back = { shown: true, rise: 1, settle: 1, light: 0.4 };
    else if (log.backAt !== null && t >= log.backAt) {
      const rise = input.reduced ? clamp01((t - log.backAt) / 0.25) : smooth((t - log.backAt) / BACK.rise);
      const settle = log.backDoneAt !== null ? (input.reduced ? clamp01((t - log.backDoneAt) / 0.2) : smooth((t - log.backDoneAt) / BACK.settle)) : 0;
      const shownFor = t - log.backAt - BACK.rise;
      const light = shownFor < 0 ? rise * 0.6 : input.reduced ? 0.6 : 0.4 + 0.6 * Math.exp(-shownFor * 0.8);
      back = { shown: true, rise, settle, light: light * (1 - 0.6 * settle) };
    }
  }
  const decor = [decorPose(log, 0, t, input), decorPose(log, 1, t, input)];
  let focus = 0;
  if (!log.skipped) {
    if (log.openAt === null) focus = 1;
    else if (!input.reduced) focus = 1 - smooth((t - log.openAt - OPEN_TIMELINE.covers[0]) / 0.9);
  }
  return { pack, cards, tome, ribbons, push, back, decor, focus };
}

export type DueEvent = { key: string; cue?: SceneCue; milestone?: SceneMilestone };

/**
 * Cues and milestones due at time `t` that are not in `fired` yet (callers add the keys).
 * A skipped log fires nothing (the machine is already at the summary).
 */
export function dueEvents(log: ChoreoLog, t: number, input: Pick<PoseInput, 'rarities' | 'hasBack' | 'reduced'>, fired: ReadonlySet<string>): DueEvent[] {
  if (log.skipped || log.openAt === null) return [];
  const out: (DueEvent & { at: number })[] = [];
  const add = (key: string, at: number, e: Omit<DueEvent, 'key'>) => {
    if (t >= at && !fired.has(key)) out.push({ key, at, ...e });
  };
  const o = log.openAt;
  add('tear', o, { cue: 'pack.tear' });
  add('burst', o + (input.reduced ? 0.05 : BURST_AT), { cue: 'pack.burst' });
  add('settled', o + settleAt(input.reduced), { milestone: { type: 'settled' } });
  let lastEnd = -Infinity;
  let all = true;
  log.flipAt.forEach((start, i) => {
    if (start === null) {
      all = false;
      return;
    }
    const rarity = input.rarities[i];
    const timing = flipTiming(rarity, input.reduced);
    if (timing.wait > 0.3) add(`charge:${i}`, start, { cue: 'pack.charge' });
    add(`flip:${i}`, start + timing.wait, { cue: 'pack.flip' });
    add(`face:${i}`, start + timing.wait + timing.turn * 0.5, { cue: `pack.reveal.${rarity}`, milestone: { type: 'faceShown', index: i } });
    // the summary waits until the best card has had its moment at full light
    const hold = input.reduced ? 0.15 : rarity === 'legendary' ? 1.3 : rarity === 'epic' ? 0.6 : 0.15;
    lastEnd = Math.max(lastEnd, start + timing.wait + timing.turn + hold);
  });
  if (all && log.flipAt.length > 0) add('flipsDone', lastEnd, { milestone: { type: 'flipsDone' } });
  if (input.hasBack && log.backAt !== null) {
    const shown = log.backAt + (input.reduced ? 0.25 : BACK.rise);
    add('backShown', shown, { cue: 'meta.cardBack.unlockEpic', milestone: { type: 'backShown' } });
    if (log.backDoneAt === null) add('backDone', shown + BACK.hold, { milestone: { type: 'backDone' } });
  }
  return out.sort((a, b) => a.at - b.at).map(({ key, cue, milestone }) => ({ key, cue, milestone }));
}

/** Every event key of a log (marked as fired on skip / restore so nothing plays late). */
export function allEventKeys(n: number): string[] {
  const keys = ['tear', 'burst', 'settled', 'flipsDone', 'backShown', 'backDone'];
  for (let i = 0; i < n; i++) keys.push(`charge:${i}`, `flip:${i}`, `face:${i}`);
  return keys;
}

/**
 * Deterministic log for a pinned clock (dev tool screenshots): the pack opened at 0 and the
 * revealed cards turned like "Reveal all" right after settling.
 */
export function scriptedLog(phase: string, revealed: readonly boolean[], reduced: boolean, skipped: boolean): ChoreoLog {
  const log = emptyLog(revealed.length);
  if (skipped) return { ...log, skipped: true, flipAt: revealed.map(() => 0) };
  if (phase === 'sealed' || phase === 'tearing') return log;
  const opened = { ...log, openAt: 0 };
  return stampFlips(opened, revealed, settleAt(reduced), reduced);
}
