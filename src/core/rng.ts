/**
 * Small seeded PRNG (mulberry32). VFX and placeholder animations take randomness from an
 * `Rng` instead of Math.random so screenshots and replays are deterministic when seeded.
 */
export interface Rng {
  /** [0, 1) */
  next(): number;
  range(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed = 0x9e3779b9): Rng {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    pick: (items) => items[Math.floor(next() * items.length) % items.length],
  };
}
