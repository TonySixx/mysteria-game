/**
 * Beat timings in seconds at 1× (tuned in the playground). The pacing rules behind them:
 *
 * - Own actions are snappy: the player already knows what they did, the card or arrow is
 *   already where they released it, so anticipation is short and the next action can follow
 *   while tails (numbers, dust, shards) still play.
 * - Opponent actions are readable: a card is revealed long enough to read its name before it
 *   resolves, a chosen target is shown with an arrow first (TARGETING-PROPOSAL §6.3).
 * - Every hit follows anticipation → impact → reaction: wind-up/projectile, contact (state
 *   commits, hit-stop), recoil/numbers/shatter. Commits happen AT impact, never before.
 * - Simultaneous things (both combat hits, an area spell) land together; things that happen
 *   one after another in the engine (Magic Arrows, interleaved deaths and deathrattles) are
 *   spaced so each one can be followed.
 * - Big moments get accents (hit-stop, slow motion, camera push, shake): legendary summon,
 *   lethal blow, big area spell, secret reveal, game over. Accents never stack into sluggishness:
 *   MatchController rate-limits slow motion, catch-up and reduced motion drop them.
 * - AI pauses ~0.6–2 s between actions, so one ordinary action should be over in ≈ 1–1.5 s.
 */
export const TIMINGS = {
  intro: { firstLineAt: 0.8, secondLineAt: 2.4, lineGap: 0.2, bannerAt: 3.2, duration: 4.1, hold: 3.6 },
  turn: {
    self: { duration: 1.05, hold: 0.5, banner: 1.15 },
    opponent: { duration: 0.8, hold: 0.38, banner: 0.9 },
    manaAt: 0.22,
    thawAt: 0.34,
    thawGap: 0.05,
  },
  turnEnd: { duration: 0.15, hold: 0.08 },
  play: {
    /** Own card the player just released (it is already over the board). */
    pending: { duration: 0.26, hold: 0.16 },
    /** Own card played without a drag (keyboard, tap on "Cast", reconnect): short flight. */
    own: { duration: 0.45, hold: 0.32 },
    /** Opponent card: flies to the reveal spot and stays readable. */
    reveal: { unit: 0.72, spell: 0.88, secret: 0.5, legendaryExtra: 0.35 },
    /** Arrow from the revealed card to a chosen target, before the effect. */
    aim: { at: 0.32, duration: 0.6 },
  },
  summon: {
    common: { slamAt: 0.16, duration: 0.6, hold: 0.32 },
    rare: { slamAt: 0.2, duration: 0.72, hold: 0.38 },
    epic: { slamAt: 0.24, duration: 0.85, hold: 0.46 },
    legendary: { slamAt: 0.42, duration: 2.1, hold: 1.4, slowMoMs: 650, focusFor: 1.6 },
    token: { slamAt: 0.12, duration: 0.55, hold: 0.24, stagger: 0.14 },
    /** Own unit released at the slot: the slam comes sooner. */
    pendingSpeedup: 0.08,
  },
  attack: {
    self: { windup: 0.14, impactAt: 0.34 },
    opponent: { windup: 0.24, impactAt: 0.47 },
    resume: { impactAt: 0.2 },
    recover: 0.42,
    holdAfterImpact: 0.26,
    windupHold: { duration: 0.3, hold: 0.26 },
    cancel: { duration: 0.35, hold: 0.15 },
    cursedGap: 0.24,
  },
  death: {
    crack: 0.3,
    reflow: 0.5,
    /** After the lethal hit, before the unit leaves the presented board. */
    afterHit: 0.08,
    gap: 0.06,
    tail: 0.85,
    standalone: { commitAt: 0.08, duration: 1.0, hold: 0.42 },
  },
  /** Spacing between consecutive commits inside an effect segment. */
  cascade: {
    area: 0.045,
    sequential: 0.27,
    calm: 0.14,
    summon: 0.14,
    draw: 0.18,
    hand: 0.22,
    change: 0.08,
    mana: 0.05,
    /** Reactions inside a chain: next commit after the previous one. */
    nested: 0.1,
    /** Outer effects resume this long after a reaction's last commit. */
    resume: 0.12,
    /** Outer hits later than `start + coverWindow` get their own impact effect. */
    coverWindow: 0.2,
    /** Visual tail after the last commit of a segment. */
    tail: 0.55,
    /** The next beat may start this long after the last commit. */
    holdPad: 0.22,
  },
  cast: {
    /** Lead-in for causes with nothing to hit on the board (draws, summons, mana). */
    noTargetLead: 0.38,
  },
  trigger: {
    pulse: 0.26,
    castAt: 0.16,
    /** Reaction inside a chain: pulse this long after the event it reacts to. */
    nestedGap: 0.1,
    /** Reaction hitting another entity: at least this long from pulse to impact. */
    zapMin: 0.22,
    /** Reaction on itself / hand / mana: commit this long after the pulse. */
    selfDelay: 0.16,
  },
  heroPower: { castAt: 0.14 },
  secret: {
    set: { commitAt: 0.38, duration: 0.6, hold: 0.36 },
    reveal: { commitAt: 0.3, holdFor: 1.0, castAt: 0.9, duration: 1.5, hold: 1.25, slowMoMs: 380, focusFor: 1.3 },
  },
  draw: { flight: 0.5, duration: 0.62, hold: 0.26, stagger: 0.18 },
  burn: { duration: 1.25, hold: 0.8 },
  fatigue: { impactAt: 0.62, duration: 1.15, hold: 0.85 },
  ready: { stagger: 0.06 },
  hand: { duration: 0.65, hold: 0.36 },
  redraw: { base: 1.0, perCard: 0.12, commitAt: 0.45 },
  control: { duration: 1.0, leadIn: 0.45, landAt: 0.75 },
  transform: { duration: 0.85, leadIn: 0.3, igniteAt: 0.35 },
  bounce: { duration: 0.85, leadIn: 0.3 },
  standaloneEffect: { start: 0.12 },
  swap: { swapAt: 0.75, duration: 1.4 },
  mana: { duration: 0.4 },
  countered: { duration: 0.75, hold: 0.55 },
  gameOver: { defeatFor: 1.6, revealAt: 1.7, duration: 3.0, hold: 3.0 },
  accents: {
    hitStopMs: 55,
    heavyHitStopMs: 80,
    aoeHitStopMs: 70,
    /** A spell's hit kills a unit (once per effect, however many it kills). */
    spellKillHitStopMs: 60,
    lethal: { hitStopMs: 140, slowMoMs: 1100, slowMoScale: 0.3, focusFor: 1.8 },
  },
} as const;

/** Damage at or above this is a "heavy" hit (bigger impact, shake). Style bible §1.6. */
export const HEAVY_HIT = 5;

/** An area effect with at least this many damage targets gets the AoE accent. */
export const BIG_AOE_TARGETS = 3;

/** Total damage of one cause at or above this gets a heavy shake. */
export const BIG_AOE_DAMAGE = 10;
