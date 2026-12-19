import { describe, expect, it } from 'vitest';
import { GameClock } from './clock';

describe('GameClock', () => {
  it('runs at real time without holds', () => {
    const clock = new GameClock();
    expect(clock.advance(0.05)).toBeCloseTo(0.05);
    expect(clock.realSecondsUntil(1)).toBeCloseTo(1);
  });

  it('a hit-stop nearly freezes game time for its length', () => {
    const clock = new GameClock();
    clock.hitStop(100);
    expect(clock.advance(0.05)).toBeCloseTo(0.05 * 0.02);
    // 0.05 s of the stop left (~0.001 game s), then real time.
    expect(clock.realSecondsUntil(0.5)).toBeCloseTo(0.05 + (0.5 - 0.05 * 0.02), 4);
  });

  it('slow motion stretches real time until it ends', () => {
    const clock = new GameClock();
    clock.slowMotion(1000, 0.5);
    // 0.2 game s at half speed = 0.4 real s.
    expect(clock.realSecondsUntil(0.2)).toBeCloseTo(0.4);
    // 1 game s: 0.5 game s during the 1 s of slow motion, then 0.5 s at 1×.
    expect(clock.realSecondsUntil(1)).toBeCloseTo(1.5);
    expect(clock.advance(0.1)).toBeCloseTo(0.05);
  });

  it('is infinite while paused and zero for past times', () => {
    const clock = new GameClock();
    expect(clock.realSecondsUntil(0)).toBe(0);
    clock.setBaseScale(0);
    expect(clock.realSecondsUntil(1)).toBe(Number.POSITIVE_INFINITY);
  });

  it('clearHolds drops stops and slow motion', () => {
    const clock = new GameClock();
    clock.slowMotion(5000, 0.1);
    clock.clearHolds();
    expect(clock.realSecondsUntil(1)).toBeCloseTo(1);
  });
});
