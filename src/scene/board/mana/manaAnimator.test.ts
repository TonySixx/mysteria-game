// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DRAIN_STAGGER, FILL_STAGGER, LOCK_TIME, ManaAnimator, REFUSAL_TIME, SHAKE_TIME } from './manaAnimator';
import { MANA_SLOTS, type ManaValues } from './manaState';

const FRAME = 1 / 120;
const values = (mana: number, maxMana: number, pendingOverload = 0, pendingBonusMana = 0): ManaValues => ({ mana, maxMana, pendingOverload, pendingBonusMana });

function animator(start: ManaValues, opts: { reduced?: boolean; decorative?: boolean } = {}): ManaAnimator {
  const a = new ManaAnimator(opts.reduced ?? false, opts.decorative ?? true);
  a.setState(start);
  a.step(FRAME);
  return a;
}

/** Steps `seconds` in frames, calling `each(time)` after every frame. */
function run(a: ManaAnimator, seconds: number, each?: (t: number) => void): void {
  for (let t = FRAME; t <= seconds + 1e-9; t += FRAME) {
    a.step(FRAME);
    each?.(t);
  }
}

const rgb = (a: ManaAnimator, i: number) => [a.glow[i * 3], a.glow[i * 3 + 1], a.glow[i * 3 + 2]] as const;
const isRed = (a: ManaAnimator, i: number) => {
  const [r, g, b] = rgb(a, i);
  return r > 0.3 && r > 2 * g && r > 2 * b;
};
const glowSum = (a: ManaAnimator, i: number) => rgb(a, i).reduce((s, c) => s + c, 0);
const settle = (a: ManaAnimator) => run(a, 2);

describe('ManaAnimator: resting state', () => {
  it('snaps to the first state (lit, dark, empty sockets)', () => {
    const a = animator(values(7, 10));
    expect(Array.from(a.lit)).toEqual([1, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
    expect(Array.from(a.spent)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
    expect(a.animating).toBe(false);
    expect(a.shakeX).toBe(0);
  });

  it('goes idle: step reports no change once everything has settled', () => {
    const a = animator(values(7, 10));
    expect(a.step(FRAME)).toBe(false);
    a.setState(values(4, 10));
    expect(a.step(FRAME)).toBe(true);
    settle(a);
    expect(a.step(FRAME)).toBe(false);
  });

  it('writes into the same buffers every frame (no per-frame allocation)', () => {
    const a = animator(values(3, 10));
    const outputs = () => [a.lit, a.spent, a.bright, a.bonus, a.glow, a.lock];
    const before = outputs();
    a.setState(values(10, 10));
    a.setPreview(4);
    a.refuse(null);
    run(a, 0.5);
    outputs().forEach((buffer, k) => expect(buffer).toBe(before[k]));
  });

  it('survives bad frame times', () => {
    const a = animator(values(3, 10));
    a.setState(values(10, 10));
    expect(() => a.step(Number.NaN)).not.toThrow();
    expect(() => a.step(-1)).not.toThrow();
    expect(() => a.step(Number.POSITIVE_INFINITY)).not.toThrow();
  });
});

describe('ManaAnimator: fill at turn start', () => {
  it('lights the crystals one after another, left to right', () => {
    // End of the last turn 4 of 9 spent; turn start: 10 crystals, refilled.
    const a = animator(values(4, 9));
    const first = new Array<number>(MANA_SLOTS).fill(-1);
    a.setState(values(10, 10));
    // Before its turn a socket keeps the dark crystal it had (or nothing).
    a.step(FRAME);
    expect(a.lit[8]).toBe(0);
    expect(a.spent[8]).toBe(1);
    run(a, 1, (t) => {
      for (let i = 0; i < MANA_SLOTS; i += 1) if (first[i] < 0 && a.lit[i] > 0.05) first[i] = t;
    });
    const filled = first.slice(4);
    for (let k = 1; k < filled.length; k += 1) {
      expect(filled[k]).toBeGreaterThan(filled[k - 1]);
      expect(filled[k] - filled[k - 1]).toBeCloseTo(FILL_STAGGER, 1);
    }
    expect(Array.from(a.lit)).toEqual(new Array(MANA_SLOTS).fill(1));
    expect(Array.from(a.spent)).toEqual(new Array(MANA_SLOTS).fill(0));
  });

  it('pops each crystal in with an overshoot and a flash', () => {
    const a = animator(values(0, 3));
    a.setState(values(4, 4));
    let overshoot = 0;
    let flash = 0;
    run(a, 0.6, () => {
      overshoot = Math.max(overshoot, a.lit[0]);
      flash = Math.max(flash, a.bright[0]);
    });
    expect(overshoot).toBeGreaterThan(1.05);
    expect(flash).toBeGreaterThan(1.5);
    expect(a.lit[0]).toBe(1);
    expect(a.bright[0]).toBe(1);
  });
});

describe('ManaAnimator: spending', () => {
  it('drains the spent crystals right to left with a small pop, leaving dark crystals', () => {
    const a = animator(values(7, 10));
    a.setState(values(4, 10));
    const popped = new Array<number>(MANA_SLOTS).fill(-1);
    let peak = 0;
    run(a, 1, (t) => {
      for (let i = 4; i < 7; i += 1) if (popped[i] < 0 && a.lit[i] > 1.001) popped[i] = t;
      peak = Math.max(peak, a.lit[4], a.lit[5], a.lit[6]);
    });
    expect(popped[6]).toBeLessThan(popped[5]);
    expect(popped[5]).toBeLessThan(popped[4]);
    expect(popped[5] - popped[6]).toBeCloseTo(DRAIN_STAGGER, 1);
    expect(peak).toBeGreaterThan(1.1);
    expect(Array.from(a.lit.slice(4, 7))).toEqual([0, 0, 0]);
    expect(Array.from(a.spent.slice(4, 7))).toEqual([1, 1, 1]);
    // Untouched crystals do not move.
    expect(Array.from(a.lit.slice(0, 4))).toEqual([1, 1, 1, 1]);
  });

  it('pops the counter when the number changes', () => {
    const a = animator(values(7, 10));
    a.setState(values(4, 10));
    let pop = 1;
    run(a, 0.4, () => (pop = Math.max(pop, a.labelPop)));
    expect(pop).toBeGreaterThan(1.1);
    expect(a.labelPop).toBeCloseTo(1, 6);
  });
});

describe('ManaAnimator: refusal (not enough mana)', () => {
  it('shakes the bar and flashes the missing sockets and the counter red', () => {
    const a = animator(values(4, 10));
    a.refuse(9);
    let shake = 0;
    let label = 0;
    const red = new Array<boolean>(MANA_SLOTS).fill(false);
    run(a, 0.15, () => {
      shake = Math.max(shake, Math.abs(a.shakeX));
      label = Math.max(label, a.labelFlash);
      for (let i = 0; i < MANA_SLOTS; i += 1) red[i] ||= isRed(a, i);
    });
    expect(shake).toBeGreaterThan(0.02);
    expect(label).toBeGreaterThan(0.5);
    expect(red).toEqual([false, false, false, false, true, true, true, true, true, false]);
  });

  it('settles back to rest', () => {
    const a = animator(values(4, 10));
    a.refuse(9);
    run(a, Math.max(REFUSAL_TIME, SHAKE_TIME) + 0.05);
    expect(a.shakeX).toBe(0);
    expect(a.labelFlash).toBe(0);
    for (let i = 0; i < MANA_SLOTS; i += 1) expect(isRed(a, i)).toBe(false);
    expect(a.animating).toBe(false);
  });

  it('points at the next socket when the cost is unknown', () => {
    const a = animator(values(4, 10));
    a.refuse(null);
    a.step(FRAME);
    expect(Array.from({ length: MANA_SLOTS }, (_, i) => isRed(a, i))).toEqual([false, false, false, false, true, false, false, false, false, false]);
  });
});

describe('ManaAnimator: preview of a cost', () => {
  it('pulses the crystals the cost would spend', () => {
    const a = animator(values(7, 10));
    a.setPreview(3);
    const low = new Array<number>(MANA_SLOTS).fill(Infinity);
    const high = new Array<number>(MANA_SLOTS).fill(0);
    run(a, 1, () => {
      for (let i = 0; i < MANA_SLOTS; i += 1) {
        low[i] = Math.min(low[i], glowSum(a, i));
        high[i] = Math.max(high[i], glowSum(a, i));
      }
    });
    for (const i of [4, 5, 6]) {
      expect(low[i]).toBeGreaterThan(high[0]);
      expect(high[i] - low[i]).toBeGreaterThan(0.5);
    }
    // The crystals that stay are steady.
    expect(high[0] - low[0]).toBeLessThan(1e-6);
    a.setPreview(null);
    a.step(FRAME);
    expect(glowSum(a, 5)).toBeCloseTo(glowSum(a, 0), 6);
  });

  it('glows faint red where an unaffordable cost reaches past the mana', () => {
    const a = animator(values(7, 10));
    a.setPreview(9);
    a.step(FRAME);
    expect(isRed(a, 7)).toBe(true);
    expect(isRed(a, 8)).toBe(true);
    expect(isRed(a, 9)).toBe(false);
    expect(glowSum(a, 6)).toBeCloseTo(glowSum(a, 0), 6);
  });

  it('follows a spend while previewing (the pulse moves with the mana)', () => {
    const a = animator(values(7, 10));
    a.setPreview(2);
    a.setState(values(5, 10));
    settle(a);
    a.step(FRAME);
    expect(glowSum(a, 4)).toBeGreaterThan(glowSum(a, 0));
    expect(glowSum(a, 6)).toBe(0);
  });
});

describe('ManaAnimator: temporary mana and overload', () => {
  it('tints bonus crystals and glows gold where bonus mana is promised', () => {
    const a = animator(values(8, 7, 0, 0), { decorative: false });
    expect(a.bonus[7]).toBe(1);
    expect(a.bonus[6]).toBe(0);
    const [r, , b] = rgb(a, 7);
    expect(r).toBeGreaterThan(b);
    const promised = animator(values(5, 5, 0, 2), { decorative: false });
    expect(glowSum(promised, 6)).toBeGreaterThan(0);
    expect(glowSum(promised, 8)).toBe(0);
  });

  it('fades the lock rune in on the sockets an overload will lock', () => {
    const a = animator(values(3, 6));
    a.setState(values(3, 6, 2));
    a.step(FRAME);
    expect(a.lock[5]).toBeGreaterThan(0);
    expect(a.lock[5]).toBeLessThan(1);
    run(a, LOCK_TIME + 0.02);
    expect(Array.from(a.lock)).toEqual([0, 0, 0, 0, 0, 1, 1, 0, 0, 0]);
  });
});

describe('ManaAnimator: reduced motion', () => {
  it('makes every change instant', () => {
    const a = animator(values(4, 9), { reduced: true });
    a.setState(values(10, 10, 2));
    expect(a.animating).toBe(false);
    a.step(FRAME);
    expect(Array.from(a.lit)).toEqual(new Array(MANA_SLOTS).fill(1));
    expect(Array.from(a.lock)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
    expect(a.labelPop).toBe(1);
  });

  it('shows a refusal without shaking and a preview without pulsing', () => {
    const a = animator(values(4, 10), { reduced: true });
    a.refuse(6);
    let shake = 0;
    run(a, 0.2, () => (shake = Math.max(shake, Math.abs(a.shakeX))));
    expect(shake).toBe(0);
    expect(isRed(a, 4)).toBe(true);
    const b = animator(values(7, 10), { reduced: true });
    b.setPreview(3);
    const seen = new Set<number>();
    run(b, 1, () => seen.add(Math.round(glowSum(b, 5) * 1e6)));
    expect(seen.size).toBe(1);
    expect(glowSum(b, 5)).toBeGreaterThan(glowSum(b, 0));
  });

  it('snaps a running animation when switched on', () => {
    const a = animator(values(0, 9));
    a.setState(values(10, 10));
    a.step(FRAME);
    a.setReducedMotion(true);
    a.step(FRAME);
    expect(a.animating).toBe(false);
    expect(Array.from(a.lit)).toEqual(new Array(MANA_SLOTS).fill(1));
  });
});

describe('ManaAnimator: low quality tier (decorative off)', () => {
  it('drops the resting halo and the fill flashes, keeps what carries information', () => {
    const a = animator(values(4, 9), { decorative: false });
    for (let i = 0; i < MANA_SLOTS; i += 1) expect(glowSum(a, i)).toBe(0);
    a.setState(values(10, 10));
    let glow = 0;
    run(a, 1, () => {
      for (let i = 0; i < MANA_SLOTS; i += 1) glow = Math.max(glow, glowSum(a, i));
    });
    expect(glow).toBe(0);
    a.setState(values(2, 10));
    settle(a);
    a.refuse(5);
    a.step(FRAME);
    expect(isRed(a, 3)).toBe(true);
    a.setPreview(2);
    a.step(FRAME);
    expect(glowSum(a, 1)).toBeGreaterThan(0);
  });

  it('keeps the halo on the higher tiers', () => {
    const a = animator(values(4, 9));
    expect(glowSum(a, 0)).toBeGreaterThan(0);
    expect(glowSum(a, 5)).toBe(0);
  });
});
