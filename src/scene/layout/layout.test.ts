import { describe, expect, it } from 'vitest';
import { BOARD } from './dimensions';
import { insertionIndex, rowWithGap, slotPitch, slotX, unitPosition } from './boardLayout';
import { handLayout } from './handLayout';

describe('board layout', () => {
  it('centres rows of any size with an even pitch per row', () => {
    expect(slotX(0, 1)).toBe(0);
    expect(slotX(0, 2)).toBeCloseTo(-BOARD.slotPitchSelf / 2);
    expect(slotX(0, 2, 'opponent')).toBeCloseTo(-BOARD.slotPitchOpponent / 2);
    expect(slotX(6, 7) - slotX(5, 7)).toBeCloseTo(slotPitch(7, 'self'));
    expect(slotX(1, 7, 'opponent') - slotX(0, 7, 'opponent')).toBeCloseTo(slotPitch(7, 'opponent'));
    expect(unitPosition('self', 0, 1)[2]).toBeGreaterThan(0);
    expect(unitPosition('opponent', 0, 1)[2]).toBeLessThan(0);
  });

  it('a full row of 7 fits on the table', () => {
    expect(Math.abs(slotX(0, 7)) + 0.8).toBeLessThan(BOARD.halfWidth);
  });

  it('insertion index follows the pointer', () => {
    expect(insertionIndex(-100, 3)).toBe(0);
    expect(insertionIndex(-0.5, 3)).toBe(1);
    expect(insertionIndex(0.5, 3)).toBe(2);
    expect(insertionIndex(100, 3)).toBe(3);
    expect(insertionIndex(0, 0)).toBe(0);
    expect(insertionIndex(slotX(1, 3, 'opponent') - 0.01, 3, 'opponent')).toBe(1);
  });

  it('opens a gap for the previewed unit', () => {
    const row = rowWithGap('self', 2, 1);
    expect(row[0][0]).toBeCloseTo(slotX(0, 3));
    expect(row[1][0]).toBeCloseTo(slotX(2, 3));
    const opp = rowWithGap('opponent', 5, 2);
    expect(opp[4][0]).toBeCloseTo(slotX(5, 6, 'opponent'));
  });
});

describe('hand layout', () => {
  it('is symmetric and spreads around the hovered card', () => {
    const slots = handLayout({ count: 5, viewWidth: 12, cardWidth: 1.5 });
    expect(slots[0].x).toBeCloseTo(-slots[4].x);
    expect(slots[0].roll).toBeCloseTo(-slots[4].roll);
    const hovered = handLayout({ count: 5, viewWidth: 12, cardWidth: 1.5, hovered: 2 });
    expect(hovered[1].x).toBeLessThan(slots[1].x);
    expect(hovered[3].x).toBeGreaterThan(slots[3].x);
  });

  it('a 10-card hand stays inside a narrow (portrait) view', () => {
    const slots = handLayout({ count: 10, viewWidth: 5, cardWidth: 1.5 });
    expect(slots[9].x - slots[0].x).toBeLessThanOrEqual(5 * 0.62 + 1e-6);
  });
});
