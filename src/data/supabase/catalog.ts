import type { CatalogService, CollectionService } from '../services';
import type { DataContext } from './context';
import { cardFromRow, challengeFromRow, heroFromRow, packFromRow } from './mappers';
import { num, obj, rows, run, type Row } from './raw';

/** Public catalogue tables (read-only for clients; RLS read for everyone). */
export function createCatalogService(ctx: DataContext): CatalogService {
  const { db } = ctx;
  return {
    async getCards() {
      return rows(await run(db.from('cards').select('*').order('mana_cost').order('name'))).map(cardFromRow);
    },
    async getHeroes() {
      return rows(await run(db.from('heroes').select('*').order('id'))).map(heroFromRow);
    },
    async getPacks() {
      return rows(await run(db.from('card_packs').select('*').order('price').order('id'))).map(packFromRow);
    },
    async getChallenges() {
      return rows(await run(db.from('challenges').select('*').order('id'))).map(challengeFromRow);
    },
  };
}

export function createCollectionService(ctx: DataContext): CollectionService {
  const { db } = ctx;
  return {
    async getMyCards() {
      const uid = await ctx.uid();
      return rows(await run(db.from('player_cards').select('quantity, card:cards(*)').eq('player_id', uid)))
        .filter((r) => r.card && num(r.quantity) > 0)
        .map((r) => ({ card: cardFromRow(obj(r.card)), quantity: num(r.quantity) }))
        .sort((a, b) => a.card.manaCost - b.card.manaCost || a.card.name.localeCompare(b.card.name));
    },
    async getMyGold() {
      const uid = await ctx.uid();
      return num((await run<Row | null>(db.from('player_currency').select('gold_amount').eq('player_id', uid).maybeSingle()))?.gold_amount);
    },
  };
}
