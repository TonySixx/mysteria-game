/**
 * Base beat timings in seconds at 1× (tuned in the playground; the AI pauses ~1.9–2.1 s between
 * actions, so one action's beats should stay under ~1.8 s).
 */
export const TIMINGS = {
  playCard: { duration: 0.5, holdUnit: 0.32, holdSpell: 0.42 },
  summon: { duration: 0.9, hold: 0.45, stagger: 0.12 },
  summonLegendary: { duration: 2.2, hold: 1.2 },
  attack: { impactAt: 0.45, duration: 1.0, hold: 0.85 },
  death: { commitAt: 0.3, duration: 1.1, hold: 0.6 },
  draw: { duration: 0.55, hold: 0.3, stagger: 0.15 },
  effectGroup: { duration: 0.7, hold: 0.45 },
  gameStart: { duration: 3.2, hold: 2.6 },
  turnStart: { duration: 1.1, hold: 0.7 },
  turnEnd: { duration: 0.2, hold: 0.1 },
  trigger: { duration: 0.35, hold: 0.3 },
  secretSet: { duration: 0.6, hold: 0.4 },
  secretReveal: { commitAt: 1.1, duration: 1.6, hold: 1.3 },
  gameOver: { duration: 2.5, hold: 2.5 },
  mana: { duration: 0.3, hold: 0 },
  generic: { duration: 0.4, hold: 0.3 },
} as const;

/** Damage at or above this is a "heavy" hit (bigger impact, shake). Style bible §1.6. */
export const HEAVY_HIT = 5;
