import { DataError, isDataError } from '../errors';
import type { StoreService } from '../services';
import type { PackCard, PackPurchase } from '../types';
import { loadOwned } from './account';
import type { DataContext } from './context';
import { toDataError } from './errorMap';
import { cardBackRefFromJson, cardFromRow } from './mappers';
import { bool, num, numOrNull, obj, parseJson, rows, run, type Row } from './raw';

/** isNew/owned for each card of a pack, given the owned quantities AFTER the purchase. */
export function packCardsFromPurchase(cards: Row[], ownedAfter: ReadonlyMap<number, number>): PackCard[] {
  const inPack = new Map<number, number>();
  for (const c of cards) inPack.set(num(c.id), (inPack.get(num(c.id)) ?? 0) + 1);
  const seen = new Map<number, number>();
  return cards.map((r) => {
    const card = cardFromRow(r);
    const k = (seen.get(card.id) ?? 0) + 1;
    seen.set(card.id, k);
    const before = Math.max(0, (ownedAfter.get(card.id) ?? inPack.get(card.id) ?? 0) - (inPack.get(card.id) ?? 0));
    return { ...card, isNew: before + k === 1, owned: before + k };
  });
}

export function createStoreService(ctx: DataContext): StoreService {
  const { db } = ctx;

  async function buyTransitional(packId: number): Promise<PackPurchase> {
    // TRANSITIONAL: 1.x `purchase_card_pack(p_pack_id, p_user_id)`. Since the phase-0 hotfix it
    // refuses any user id other than the caller's; `buy_pack` (a50) takes none.
    const uid = await ctx.uid();
    const cards = rows(parseJson(await ctx.rpc('purchase_card_pack', { p_pack_id: packId, p_user_id: uid })));
    const ids = [...new Set(cards.map((c) => num(c.id)))];
    const [owned, wallet] = await Promise.all([
      loadOwned(ctx, uid, ids).catch(() => new Map<number, number>()),
      run<Row | null>(db.from('player_currency').select('gold_amount').eq('player_id', uid).maybeSingle()).catch(() => null),
    ]);
    return { packId, cards: packCardsFromPurchase(cards, owned), goldBalance: wallet ? num(wallet.gold_amount) : null, cardBack: null };
  }

  /** Adds `details.missing` (gold still needed) to a "not enough gold" error, best effort. */
  async function withMissingGold(error: unknown, packId: number): Promise<never> {
    if (!isDataError(error, 'insufficientGold')) throw error;
    try {
      const uid = await ctx.uid();
      const [pack, wallet] = await Promise.all([
        run<Row | null>(db.from('card_packs').select('price').eq('id', packId).maybeSingle()),
        run<Row | null>(db.from('player_currency').select('gold_amount').eq('player_id', uid).maybeSingle()),
      ]);
      const missing = num(pack?.price) - num(wallet?.gold_amount);
      if (missing > 0) throw new DataError('insufficientGold', { message: `Not enough gold. You need ${missing} more.`, details: { missing }, cause: error });
    } catch (enriched) {
      if (isDataError(enriched, 'insufficientGold')) throw enriched;
    }
    throw error;
  }

  return {
    async buyPack(packId) {
      try {
        return await ctx.caps.prefer(
          'rpc.buy_pack',
          'function',
          async () => {
            const r = obj(await ctx.rpc('buy_pack', { p_pack_id: packId }));
            const cards: PackCard[] = rows(r.cards).map((c) => ({ ...cardFromRow(c), isNew: bool(c.isNew), owned: num(c.owned, 1) }));
            return { packId: num(r.packId, packId), cards, goldBalance: numOrNull(r.goldBalance), cardBack: r.cardBack ? cardBackRefFromJson(r.cardBack) : null };
          },
          () => buyTransitional(packId),
        );
      } catch (error) {
        return withMissingGold(toDataError(error, 'pack'), packId);
      }
    },
  };
}
