/**
 * Motion of one mana bar (pure, frame-stepped, no three.js, no allocation per frame). It turns
 * state changes into per-socket visuals that `ManaBar` copies into its instanced meshes:
 *
 * - fill: crystals light one after another (left to right, `FILL_STAGGER` apart), each popping in
 *   with an overshoot and a cyan flash;
 * - drain: spent crystals (right to left) pop, burst into a white-cyan spark and shrink away, the
 *   dark crystal settles into the socket behind them;
 * - grow / vanish: an owned crystal appears / leaves while dark;
 * - refusal (not enough mana): the bar shakes, the sockets the play was missing flash red twice
 *   and the counter blinks red;
 * - preview (a lifted card / armed power): the crystals it would spend pulse; what it cannot pay
 *   glows faint red;
 * - temporary (bonus) crystals glow gold, sockets promised bonus mana next turn shimmer gold,
 *   sockets the overload will lock next turn carry a lock rune.
 *
 * Reduced motion: every change is instant (no stagger, pop, shake or pulse); a refusal is a red
 * glow that fades out, the preview a steady highlight. No information is dropped.
 * `decorative = false` (low quality tier) drops the resting halo and the fill / drain flashes;
 * everything that carries information stays.
 */
import { costSlots, counterText, MANA_SLOTS, refusalSlots, slotView, type ManaValues, type SlotKind } from './manaState';

/** Seconds between two crystals filling / draining. */
export const FILL_STAGGER = 0.055;
export const DRAIN_STAGGER = 0.045;
/** Pop-in of a crystal (s). */
export const POP_TIME = 0.24;
/** Drain: pop up, then shrink away (s). */
export const DRAIN_POP = 0.06;
export const DRAIN_TIME = 0.2;
/** Fill flash / drain burst fade (s). */
export const FLASH_TIME = 0.38;
export const BURST_TIME = 0.28;
/** Refusal: red blinks and shake (s). */
export const REFUSAL_TIME = 0.62;
export const SHAKE_TIME = 0.42;
/** Shake amplitude in plate units (the tray is 3.63 wide). */
export const SHAKE_AMPLITUDE = 0.07;
/** Lock rune fade (s). */
export const LOCK_TIME = 0.15;
/** Preview pulse frequency (Hz). */
export const PULSE_HZ = 1.6;
/** Resting halo behind a lit crystal (share of the fill glow; not on the low tier). */
export const HALO = 0.75;

type Transition = 'none' | 'fill' | 'drain' | 'grow' | 'vanish';

/** Glow colours, linear RGB (additive; values above 1 bloom on the tiers that have bloom). */
export const GLOW = {
  fill: [0.25, 0.85, 1.6],
  halo: [0.3, 1.0, 1.0],
  spark: [1.1, 1.4, 1.7],
  refusal: [1.7, 0.12, 0.18],
  bonus: [1.3, 0.85, 0.22],
  preview: [0.95, 1.2, 1.35],
} as const;

type Rgb = readonly [number, number, number];

export function easeOutBack(t: number): number {
  const u = clamp01(t) - 1;
  const s = 2.1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function isLit(kind: SlotKind): boolean {
  return kind === 'filled' || kind === 'bonus';
}

export class ManaAnimator {
  /** Scale of the lit crystal in each socket (0 = none; overshoots above 1 while popping). */
  readonly lit = new Float32Array(MANA_SLOTS);
  /** Scale of the dark (spent) crystal in each socket. */
  readonly spent = new Float32Array(MANA_SLOTS);
  /** Brightness of the lit crystal (1 = rest; pops and the preview pulse raise it). */
  readonly bright = new Float32Array(MANA_SLOTS);
  /** Temporary (bonus) crystal: 1 = gold-tinted. */
  readonly bonus = new Float32Array(MANA_SLOTS);
  /** Additive glow behind each socket, linear RGB (0 = off). */
  readonly glow = new Float32Array(MANA_SLOTS * 3);
  /** Lock rune per socket (overload next turn), 0 to 1. */
  readonly lock = new Float32Array(MANA_SLOTS);
  /** Horizontal offset of the whole bar (refusal shake), plate units. */
  shakeX = 0;
  /** Counter blink toward red, 0 to 1. */
  labelFlash = 0;
  /** Counter pop (scale above 1) when the number changes. */
  labelPop = 1;

  private kinds: SlotKind[] = Array.from({ length: MANA_SLOTS }, () => 'empty' as SlotKind);
  private locked: boolean[] = Array.from({ length: MANA_SLOTS }, () => false);
  private promised: boolean[] = Array.from({ length: MANA_SLOTS }, () => false);
  private readonly transition: Transition[] = Array.from({ length: MANA_SLOTS }, () => 'none' as Transition);
  /** What the socket showed when its transition started. */
  private readonly from: SlotKind[] = Array.from({ length: MANA_SLOTS }, () => 'empty' as SlotKind);
  /** Seconds since the transition started (negative = waiting for its stagger slot). */
  private readonly clock = new Float32Array(MANA_SLOTS);
  private readonly refusal = new Uint8Array(MANA_SLOTS);
  private readonly previewSpend = new Uint8Array(MANA_SLOTS);
  private readonly previewMissing = new Uint8Array(MANA_SLOTS);
  /** `ping` progress per socket (1 = done) and its colour (1 = gain). */
  private readonly pingT = new Float32Array(MANA_SLOTS).fill(1);
  private readonly pingGain = new Uint8Array(MANA_SLOTS);
  private previewCost: number | null = null;
  private previewing = false;
  private shimmering = false;
  private shakeT = SHAKE_TIME;
  private refusalT = REFUSAL_TIME;
  private labelT = 1;
  private time = 0;
  private mana = 0;
  private counter = '';
  private initialised = false;
  /** Something changed since the last step (forces one write). */
  private dirty = true;

  constructor(
    private reducedMotion = false,
    private decorative = true,
  ) {
    this.bright.fill(1);
  }

  setReducedMotion(on: boolean): void {
    if (on === this.reducedMotion) return;
    this.reducedMotion = on;
    if (on) this.snap();
    this.dirty = true;
  }

  /** Forces the next `step` to write (new meshes to fill). */
  invalidate(): void {
    this.dirty = true;
  }

  /** Low tier: no fill / drain flashes. */
  setDecorative(on: boolean): void {
    this.decorative = on;
    this.dirty = true;
  }

  /** New state. The first call (and `animate: false`) snaps; later calls animate the difference. */
  setState(values: ManaValues, animate = true): void {
    const view = slotView(values);
    const prev = this.kinds;
    this.kinds = view.kind;
    this.locked = view.locked;
    this.promised = view.promised;
    this.mana = Math.max(0, Math.min(MANA_SLOTS, Math.floor(values.mana)));
    this.shimmering = view.kind.includes('bonus') || view.promised.includes(true);
    this.applyPreview();
    this.dirty = true;
    const counter = counterText(values);
    const counterChanged = this.initialised && counter !== this.counter;
    this.counter = counter;
    if (!this.initialised || !animate || this.reducedMotion) {
      this.initialised = true;
      this.snap();
      return;
    }
    if (counterChanged) this.labelT = 0;
    let fills = 0;
    for (let i = 0; i < MANA_SLOTS; i += 1) {
      const was = isLit(prev[i]);
      const now = isLit(view.kind[i]);
      if (!was && now) {
        this.from[i] = prev[i];
        this.transition[i] = 'fill';
        this.clock[i] = -fills * FILL_STAGGER;
        fills += 1;
      } else if (prev[i] === 'empty' && view.kind[i] === 'spent') {
        this.from[i] = prev[i];
        this.transition[i] = 'grow';
        this.clock[i] = 0;
      } else if (prev[i] === 'spent' && view.kind[i] === 'empty') {
        this.from[i] = prev[i];
        this.transition[i] = 'vanish';
        this.clock[i] = 0;
      }
    }
    let drains = 0;
    for (let i = MANA_SLOTS - 1; i >= 0; i -= 1) {
      if (isLit(prev[i]) && !isLit(view.kind[i])) {
        this.from[i] = prev[i];
        this.transition[i] = 'drain';
        this.clock[i] = -drains * DRAIN_STAGGER;
        drains += 1;
      }
    }
  }

  /** Lifted card / armed power: the crystals it would spend pulse (null = none). */
  setPreview(cost: number | null): void {
    if (cost === this.previewCost) return;
    this.previewCost = cost;
    this.applyPreview();
    this.dirty = true;
  }

  /**
   * Re-pops a socket that keeps its kind (the compact plate's single crystal when the number
   * changes): a flash on `gain`, a spark otherwise. Nothing with reduced motion.
   */
  ping(i: number, gain: boolean): void {
    if (this.reducedMotion || i < 0 || i >= MANA_SLOTS) return;
    this.pingT[i] = 0;
    this.pingGain[i] = gain ? 1 : 0;
    this.dirty = true;
  }

  /** A play was refused for lack of mana (`cost` null = unknown). */
  refuse(cost: number | null): void {
    this.refusal.fill(0);
    for (const i of refusalSlots(this.mana, cost)) this.refusal[i] = 1;
    this.refusalT = 0;
    this.shakeT = this.reducedMotion ? SHAKE_TIME : 0;
    this.dirty = true;
  }

  /** Jump to the resting look of the current state (resync, reduced motion). */
  snap(): void {
    this.transition.fill('none');
    this.clock.fill(0);
    this.pingT.fill(1);
    this.labelT = 1;
    for (let i = 0; i < MANA_SLOTS; i += 1) this.lock[i] = this.locked[i] ? 1 : 0;
    this.dirty = true;
  }

  /** Refusal or transition still playing (tests, dev lab). */
  get animating(): boolean {
    return this.refusalT < REFUSAL_TIME || this.shakeT < SHAKE_TIME || this.labelT < 1 || this.transitioning();
  }

  /**
   * Advances by `dt` real seconds and writes the outputs. Returns false when nothing changed
   * since the last call (the bar then skips its GPU uploads).
   */
  step(dt: number): boolean {
    const d = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    this.time += d;
    const settledFx = this.refusalT >= REFUSAL_TIME && this.shakeT >= SHAKE_TIME && this.labelT >= 1;
    if (!this.dirty && settledFx && !this.previewing && !this.shimmering && !this.transitioning()) return false;
    this.dirty = false;

    this.refusalT = Math.min(REFUSAL_TIME, this.refusalT + d);
    this.shakeT = Math.min(SHAKE_TIME, this.shakeT + d);
    this.labelT = Math.min(1, this.labelT + d / POP_TIME);
    const refusalLeft = 1 - this.refusalT / REFUSAL_TIME;
    // Two red blinks (one steady fade with reduced motion).
    const blink = this.reducedMotion ? 1 : 0.55 + 0.45 * Math.cos(((this.refusalT * 2) / REFUSAL_TIME) * Math.PI * 2);
    const refusalLevel = refusalLeft > 0 ? refusalLeft * blink : 0;
    const shakeLeft = 1 - this.shakeT / SHAKE_TIME;
    this.shakeX = this.reducedMotion || shakeLeft <= 0 ? 0 : Math.sin(this.shakeT * 58) * SHAKE_AMPLITUDE * shakeLeft * shakeLeft;
    this.labelFlash = Math.min(1, refusalLevel * 1.4);
    this.labelPop = this.reducedMotion ? 1 : 1 + 0.22 * Math.sin(Math.PI * this.labelT);

    const pulse = this.reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(this.time * Math.PI * 2 * PULSE_HZ);
    const shimmer = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(this.time * Math.PI * 2 * 0.45);

    for (let i = 0; i < MANA_SLOTS; i += 1) {
      const kind = this.kinds[i];
      let lit = isLit(kind) ? 1 : 0;
      let spent = kind === 'spent' ? 1 : 0;
      let bright = 1;
      let flash = 0;
      let burst = 0;

      const tr = this.transition[i];
      if (tr !== 'none') {
        this.clock[i] += d;
        const t = this.clock[i];
        if (tr === 'fill') {
          // A dark crystal already in the socket stays until this socket's turn, then gives way.
          const hadSpent = this.from[i] === 'spent' ? 1 : 0;
          if (t < 0) {
            lit = 0;
            spent = hadSpent;
          } else {
            lit = easeOutBack(t / POP_TIME);
            spent = hadSpent * (1 - clamp01(t / 0.1));
            flash = Math.max(0, 1 - t / FLASH_TIME);
            bright = 1 + 1.4 * flash;
            if (t >= Math.max(POP_TIME, FLASH_TIME)) this.transition[i] = 'none';
          }
        } else if (tr === 'drain') {
          const settlesDark = kind === 'spent' ? 1 : 0;
          if (t < 0) {
            lit = 1;
            spent = 0;
          } else {
            const shrink = clamp01((t - DRAIN_POP) / (DRAIN_TIME - DRAIN_POP));
            lit = t < DRAIN_POP ? 1 + 0.22 * (t / DRAIN_POP) : 1.22 * (1 - shrink) * (1 - shrink);
            spent = settlesDark * easeOutBack(clamp01((t - 0.08) / 0.18));
            burst = Math.max(0, 1 - t / BURST_TIME) * Math.min(1, t / 0.04);
            bright = 1 + 1.2 * burst;
            if (t >= Math.max(BURST_TIME, 0.26)) this.transition[i] = 'none';
          }
        } else if (tr === 'grow') {
          spent = easeOutBack(t / POP_TIME);
          if (t >= POP_TIME) this.transition[i] = 'none';
        } else {
          spent = 1 - clamp01(t / 0.16);
          if (t >= 0.16) this.transition[i] = 'none';
        }
      }

      if (this.pingT[i] < 1) {
        this.pingT[i] = Math.min(1, this.pingT[i] + d / FLASH_TIME);
        const k = 1 - this.pingT[i];
        if (this.pingGain[i] === 1) flash = Math.max(flash, k);
        else burst = Math.max(burst, k);
        bright *= 1 + k;
        lit *= 1 + 0.2 * Math.sin(Math.PI * this.pingT[i]);
      }
      this.glow[i * 3] = 0;
      this.glow[i * 3 + 1] = 0;
      this.glow[i * 3 + 2] = 0;
      if (this.decorative) {
        // The reference's lit crystals sit in a soft cyan halo; fills flash it up, drains spark.
        if (lit > 0) this.addGlow(i, GLOW.halo, HALO * Math.min(1, lit));
        if (flash > 0) this.addGlow(i, GLOW.fill, flash);
        if (burst > 0) this.addGlow(i, GLOW.spark, burst);
      }
      if (kind === 'bonus') this.addGlow(i, GLOW.bonus, 0.35 + 0.15 * shimmer);
      if (this.promised[i]) this.addGlow(i, GLOW.bonus, 0.18 + 0.22 * shimmer);
      if (this.previewSpend[i] === 1 && isLit(kind)) {
        // The crystals a payment would take flash white and bob (steady with reduced motion).
        const k = 0.45 + 0.75 * pulse;
        this.addGlow(i, GLOW.preview, k);
        bright *= 1 + 0.6 * k;
        lit *= 1 + 0.1 * (this.reducedMotion ? 0 : pulse);
      }
      if (this.previewMissing[i] === 1) this.addGlow(i, GLOW.refusal, 0.22 + 0.25 * pulse);
      if (this.refusal[i] === 1 && refusalLevel > 0) this.addGlow(i, GLOW.refusal, refusalLevel * 1.4);

      const lockTarget = this.locked[i] ? 1 : 0;
      const lock = this.reducedMotion ? lockTarget : this.lock[i] + Math.sign(lockTarget - this.lock[i]) * Math.min(Math.abs(lockTarget - this.lock[i]), d / LOCK_TIME);

      this.lit[i] = lit;
      this.spent[i] = spent;
      this.bright[i] = bright;
      this.bonus[i] = kind === 'bonus' ? 1 : 0;
      this.lock[i] = lock;
      if (lock !== lockTarget) this.dirty = true;
    }
    if (refusalLeft <= 0) this.refusal.fill(0);
    return true;
  }

  private addGlow(i: number, c: Rgb, k: number): void {
    this.glow[i * 3] += c[0] * k;
    this.glow[i * 3 + 1] += c[1] * k;
    this.glow[i * 3 + 2] += c[2] * k;
  }

  private transitioning(): boolean {
    for (let i = 0; i < MANA_SLOTS; i += 1) if (this.transition[i] !== 'none' || this.pingT[i] < 1) return true;
    return false;
  }

  private applyPreview(): void {
    this.previewSpend.fill(0);
    this.previewMissing.fill(0);
    const { spend, missing } = costSlots(this.mana, this.previewCost);
    for (const i of spend) this.previewSpend[i] = 1;
    for (const i of missing) this.previewMissing[i] = 1;
    this.previewing = spend.length > 0 || missing.length > 0;
  }
}
