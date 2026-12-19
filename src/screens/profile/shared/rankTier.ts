/**
 * Visual rank tiers for the rank emblem. The server owns the number (`profiles.rank`, PvP
 * points: start 1,000, ±25 per game, floor 0); the tier is only a presentation of it, so the
 * emblem can show progress without inventing any game rule.
 */
export type RankTierId = 'initiate' | 'adept' | 'arcanist' | 'magister' | 'archmage';

export interface RankTier {
  id: RankTierId;
  name: string;
  /** Lowest points of the tier. */
  min: number;
  /** Crystal of the emblem (UI art gem). */
  gem: 'silver' | 'teal' | 'sapphire' | 'violet' | 'gold';
}

export const RANK_TIERS: readonly RankTier[] = [
  { id: 'initiate', name: 'Initiate', min: 0, gem: 'silver' },
  { id: 'adept', name: 'Adept', min: 1100, gem: 'teal' },
  { id: 'arcanist', name: 'Arcanist', min: 1250, gem: 'sapphire' },
  { id: 'magister', name: 'Magister', min: 1450, gem: 'violet' },
  { id: 'archmage', name: 'Archmage', min: 1700, gem: 'gold' },
];

export interface RankStanding {
  tier: RankTier;
  /** The next tier, or null at the top. */
  next: RankTier | null;
  /** 0–1 progress from this tier's floor to the next tier (1 at the top). */
  progress: number;
  /** Points still needed for the next tier. */
  toNext: number;
}

export function rankStanding(points: number): RankStanding {
  const value = Number.isFinite(points) ? Math.max(0, points) : 0;
  let index = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) if (value >= RANK_TIERS[i].min) index = i;
  const tier = RANK_TIERS[index];
  const next = RANK_TIERS[index + 1] ?? null;
  if (!next) return { tier, next: null, progress: 1, toNext: 0 };
  return { tier, next, progress: (value - tier.min) / (next.min - tier.min), toNext: next.min - value };
}
