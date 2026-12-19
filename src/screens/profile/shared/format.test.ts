// A time zone with daylight saving, set before the formatters are built (review L5).
const previousTz = vi.hoisted(() => {
  const before = process.env.TZ;
  process.env.TZ = 'Europe/Prague';
  return before;
});

import { afterAll, describe, expect, it, vi } from 'vitest';
import { formatRate, formatWhen } from './format';

afterAll(() => {
  if (previousTz === undefined) delete process.env.TZ;
  else process.env.TZ = previousTz;
});

describe('formatWhen', () => {
  it('counts calendar days across the end of daylight saving (25-hour day)', () => {
    // 25 Oct 2026 in Prague has 25 hours: 23:30 is still today at 23:50.
    expect(formatWhen('2026-10-25T22:30:00Z', Date.parse('2026-10-25T22:50:00Z'))).toBe('Today, 11:30 PM');
    // Its first half hour is yesterday seen on the 26th.
    expect(formatWhen('2026-10-24T22:30:00Z', Date.parse('2026-10-26T11:00:00Z'))).toBe('Yesterday, 12:30 AM');
  });

  it('counts calendar days across the start of daylight saving (23-hour day)', () => {
    // 29 Mar 2026 has 23 hours: 00:30 that day is yesterday on the 30th, 23:30 on the 28th is not.
    expect(formatWhen('2026-03-28T23:30:00Z', Date.parse('2026-03-30T10:00:00Z'))).toBe('Yesterday, 12:30 AM');
    expect(formatWhen('2026-03-28T22:30:00Z', Date.parse('2026-03-30T10:00:00Z'))).toBe('Mar 28');
  });
});

describe('formatRate', () => {
  it('always shows one decimal so a column lines up (review L6)', () => {
    expect(formatRate(0.71)).toBe('71.0%');
    expect(formatRate(0.725)).toBe('72.5%');
    expect(formatRate(1)).toBe('100.0%');
  });
});
