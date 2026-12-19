import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataError, type CardPack, type PackPurchase } from '../../data';
import { packVariant } from '../packs/packVariant';
import { oddsPercentages, packContents } from './odds';
import { buyPacks, purchaseInFlight, resetPurchaseLock } from './purchase';

const pack: CardPack = { id: 1, name: 'Basic Pack', description: 'Contains 3 cards with at least one rare', price: 100, image: 'basic_pack', odds: null, cardCount: 3, guaranteed: null };
const result = (n: number): PackPurchase => ({ packId: 1, cards: [], goldBalance: 1000 - n * 100, cardBack: null });

describe('pack variant', () => {
  it('maps the stable image key, then the name, then the price rank', () => {
    expect(packVariant({ image: 'premium_pack', name: 'Whatever', price: 1 })).toBe('premium');
    expect(packVariant({ image: 'basic_pack', name: 'Premium-ish', price: 999 })).toBe('basic');
    expect(packVariant({ image: '', name: 'Premium Pack', price: 300 })).toBe('premium');
    expect(packVariant({ image: '', name: 'Starter', price: 100 }, [{ price: 100 }, { price: 300 }])).toBe('basic');
    expect(packVariant({ image: '', name: 'Deluxe', price: 300 }, [{ price: 100 }, { price: 300 }])).toBe('premium');
  });
});

describe('odds', () => {
  it('turns DB weights into whole percentages that sum to 100', () => {
    const basic = oddsPercentages({ weights: { common: 60, uncommon: 25, rare: 7, epic: 5, legendary: 3 }, total: 100 });
    expect(basic.map((p) => [p.rarity, p.percent])).toEqual([
      ['common', 60],
      ['uncommon', 25],
      ['rare', 7],
      ['epic', 5],
      ['legendary', 3],
    ]);
    const thirds = oddsPercentages({ weights: { rare: 1, epic: 1, legendary: 1 }, total: 3 });
    expect(thirds.reduce((a, p) => a + p.percent, 0)).toBe(100);
    const tiny = oddsPercentages({ weights: { common: 999, legendary: 1 }, total: 1000 });
    expect(tiny[1]).toMatchObject({ rarity: 'legendary', percent: 0, belowOne: true });
  });

  it('reads contents from the data and never invents numbers', () => {
    expect(packContents(pack)).toEqual({ cardCount: 3, guaranteed: null, odds: null });
    const withOdds = { ...pack, cardCount: 3, guaranteed: 'rare', odds: { weights: { common: 70, rare: 20, epic: 0, bogus: 5 }, total: 999 } } as unknown as CardPack;
    expect(packContents(withOdds)).toEqual({ cardCount: 3, guaranteed: 'rare', odds: { weights: { common: 70, rare: 20 }, total: 90 } });
    expect(packContents({ ...pack, odds: { weights: {} } } as unknown as CardPack).odds).toBeNull();
  });
});

describe('buyPacks', () => {
  afterEach(() => resetPurchaseLock());

  it('buys one pack per call, sequentially, and reports progress', async () => {
    let running = 0;
    let maxRunning = 0;
    const buy = vi.fn(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      return result(buy.mock.calls.length);
    });
    const progress: number[] = [];
    const outcome = await buyPacks(pack, 3, buy, (done) => progress.push(done));
    expect(buy).toHaveBeenCalledTimes(3);
    expect(maxRunning).toBe(1);
    expect(outcome?.bought).toHaveLength(3);
    expect(outcome?.error).toBeNull();
    expect(progress).toEqual([0, 1, 2, 3]);
  });

  it('a second run while one is in flight buys nothing (double click)', async () => {
    let release!: () => void;
    const buy = vi.fn(() => new Promise<PackPurchase>((r) => (release = () => r(result(1)))));
    const first = buyPacks(pack, 1, buy);
    expect(purchaseInFlight()).toBe(true);
    expect(await buyPacks(pack, 1, buy)).toBeNull();
    release();
    expect((await first)?.bought).toHaveLength(1);
    expect(buy).toHaveBeenCalledTimes(1);
    expect(purchaseInFlight()).toBe(false);
  });

  it('stops at the first failure and keeps what was bought', async () => {
    const buy = vi
      .fn<(id: number) => Promise<PackPurchase>>()
      .mockResolvedValueOnce(result(1))
      .mockRejectedValueOnce(new DataError('insufficientGold', { details: { missing: 50 } }));
    const outcome = await buyPacks(pack, 5, buy);
    expect(buy).toHaveBeenCalledTimes(2);
    expect(outcome?.bought).toHaveLength(1);
    expect(outcome?.error).toMatchObject({ code: 'insufficientGold' });
    expect(purchaseInFlight()).toBe(false);
  });
});
