import type { CardPack } from '../../data';
import type { Rarity } from '../../domain/types';

/** Rarity weights of a pack as stored in `card_packs.rarity_distribution` (WP-DATA `CardPack.odds`). */
export interface PackOdds {
  weights: Partial<Record<Rarity, number>>;
  total: number;
}

export interface PackContents {
  /** Cards per pack (3 until the data says otherwise). */
  cardCount: number;
  /** Rarity of the guaranteed card when the data names it; else the description says it. */
  guaranteed: Rarity | null;
  odds: PackOdds | null;
}

const RARITY_ORDER: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/**
 * Contents data of a pack. `cardCount`, `guaranteed` and `odds` are being added to `CardPack`
 * by WP-DATA (from the database); until a field is there this reads it as absent — it never
 * invents a number.
 */
export function packContents(pack: CardPack): PackContents {
  const extra = pack as CardPack & { cardCount?: unknown; guaranteed?: unknown; odds?: unknown };
  const cardCount = typeof extra.cardCount === 'number' && extra.cardCount > 0 ? extra.cardCount : 3;
  const guaranteed = RARITY_ORDER.includes(extra.guaranteed as Rarity) ? (extra.guaranteed as Rarity) : null;
  return { cardCount, guaranteed, odds: validOdds(extra.odds) };
}

function validOdds(v: unknown): PackOdds | null {
  if (typeof v !== 'object' || v === null) return null;
  const { weights } = v as { weights?: unknown };
  if (typeof weights !== 'object' || weights === null) return null;
  const clean: Partial<Record<Rarity, number>> = {};
  let sum = 0;
  for (const r of RARITY_ORDER) {
    const w = (weights as Record<string, unknown>)[r];
    if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
      clean[r] = w;
      sum += w;
    }
  }
  // The server draws `random() * sum of weights` (generate_pack_cards), so the shares are w / sum.
  return sum > 0 ? { weights: clean, total: sum } : null;
}

export interface RarityPercent {
  rarity: Rarity;
  /** Whole percent; the list sums to 100 (largest-remainder rounding). */
  percent: number;
  /** The exact share was above zero but rounds to 0 % — show it as "< 1 %". */
  belowOne: boolean;
}

/** Weights → whole percentages that add up to exactly 100, common first. */
export function oddsPercentages(odds: PackOdds): RarityPercent[] {
  const entries = RARITY_ORDER.filter((r) => (odds.weights[r] ?? 0) > 0).map((r) => ({ rarity: r, exact: ((odds.weights[r] ?? 0) / odds.total) * 100 }));
  if (entries.length === 0) return [];
  const floors = entries.map((e) => Math.floor(e.exact));
  let rest = 100 - floors.reduce((a, b) => a + b, 0);
  const order = entries.map((e, i) => ({ i, frac: e.exact - floors[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return entries.map((e, i) => ({ rarity: e.rarity, percent: floors[i], belowOne: floors[i] === 0 && e.exact > 0 }));
}
