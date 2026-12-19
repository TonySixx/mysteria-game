import type { PackCard } from '../../data';
import type { Rarity } from '../../domain/types';

const RANK: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };

export const rarityOf = (card: Pick<PackCard, 'rarity'>): Rarity => card.rarity ?? 'common';
export const rarityRank = (rarity: Rarity): number => RANK[rarity];

/**
 * Stage order of a pack's cards: slot 0 (centre, largest) gets the best card, slot 1 (left) the
 * next, slot 2 (right) the rest — ties keep the server's order. Returns indices into `cards`.
 */
export function slotOrder(cards: readonly Pick<PackCard, 'rarity'>[]): number[] {
  return cards
    .map((c, i) => ({ i, rank: RANK[rarityOf(c)] }))
    .sort((a, b) => b.rank - a.rank || a.i - b.i)
    .map((e) => e.i);
}

/** Left-to-right screen order of the stage slots for `n` cards (slot 0 is the centre). */
export function screenOrder(n: number): number[] {
  // slots: 0 centre, 1 left, 2 right, 3 far left, 4 far right
  const order: number[] = [];
  for (let s = n - 1; s >= 1; s--) if (s % 2 === 1) order.push(s);
  order.push(0);
  for (let s = 2; s < n; s += 2) order.push(s);
  return order;
}

/** "NEW", "2nd copy", … for the summary. */
export function copyLabel(card: Pick<PackCard, 'isNew' | 'owned'>): string {
  if (card.isNew) return 'New';
  const n = card.owned;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix} copy`;
}
