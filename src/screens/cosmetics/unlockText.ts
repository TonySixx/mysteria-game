/**
 * How a card back is unlocked, in plain words. The server's `description` is the source; the
 * pack-drop guarantee is spelled out here because the server text only says "a rare find"
 * (TRANSITIONAL: mirrors `unlock_rule.pity_gold` of a30 until the server text states it).
 */
import type { CardBack } from '../../data';
import { formatNumber } from '../profile/shared/format';

export const PACK_DROP_PITY_GOLD = 7500;

export interface UnlockText {
  /** Short label ("400 gold", "7 daily claims", "Card packs", "100 Hard AI wins"). */
  short: string;
  /** One or two plain sentences. */
  how: string;
  /** Label of the progress bar when the server counts progress. */
  progressLabel: string | null;
}

export function unlockText(back: Pick<CardBack, 'unlockType' | 'priceGold' | 'description' | 'progress'>): UnlockText {
  switch (back.unlockType) {
    case 'default':
      return { short: 'Starter', how: back.description || 'Every player has it.', progressLabel: null };
    case 'gold':
      return {
        short: back.priceGold === null ? 'Gold' : `${formatNumber(back.priceGold)} gold`,
        how: back.priceGold === null ? back.description : `Buy it for ${formatNumber(back.priceGold)} gold.`,
        progressLabel: null,
      };
    case 'challenge': {
      const target = back.progress?.target;
      const weekly = /weekly/i.test(back.description);
      return {
        short: target ? `${target} ${weekly ? 'weekly' : 'daily'} claims` : 'Challenges',
        how: back.description,
        progressLabel: weekly ? 'Weekly challenge rewards claimed' : 'Daily challenge rewards claimed',
      };
    }
    case 'pack_drop':
      return {
        short: 'Card packs',
        how: `${back.description || 'A rare find inside card packs.'} Every pack you buy has a small chance to contain it, and after ${formatNumber(PACK_DROP_PITY_GOLD)} gold spent on packs without finding an epic card back, the next pack brings one for sure.`,
        progressLabel: null,
      };
    case 'milestone':
      return {
        short: back.progress ? `${back.progress.target} Hard AI wins` : 'Milestone',
        how: `${back.description} It can never be bought.`,
        progressLabel: 'Wins against Hard AI',
      };
    default:
      return { short: '', how: back.description, progressLabel: null };
  }
}
