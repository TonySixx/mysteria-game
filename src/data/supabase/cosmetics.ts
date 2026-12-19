/**
 * Card backs (BACKEND-DESIGN §5, migration a30). There is no 1.x equivalent: until the RPCs are
 * deployed (and granted to clients) every player has exactly the default back, equipping it
 * is a no-op, and buying reports "not available yet". `getMyCardBacks` says which actions are
 * open (`canBuy` / `canEquip`) so the screen can disable them up front.
 */
import { DataError } from '../errors';
import type { CosmeticsService } from '../services';
import type { CardBackCollection } from '../types';
import type { DataContext } from './context';
import { cardBackFromJson, cardBackRefFromJson, DEFAULT_CARD_BACK, DEFAULT_CARD_BACK_ID } from './mappers';
import { cardBackActionOpenNow } from './features';
import { num, numOrNull, obj, rows } from './raw';

const ONLY_DEFAULT = { equippedId: DEFAULT_CARD_BACK_ID, backs: [DEFAULT_CARD_BACK] } as const;

export function createCosmeticsService(ctx: DataContext): CosmeticsService {
  return {
    async getMyCardBacks(): Promise<CardBackCollection> {
      return ctx.caps.prefer(
        'rpc.get_my_card_backs',
        'function',
        async (): Promise<CardBackCollection> => {
          const r = obj(await ctx.rpc('get_my_card_backs'));
          const backs = rows(r.backs).map(cardBackFromJson);
          // Open unless a real buy / equip was refused (before the lock-down, review L6); never
          // probed with a failing call (QA D2, see features.ts).
          const canBuy = cardBackActionOpenNow(ctx, 'rpc.buy_card_back');
          const canEquip = cardBackActionOpenNow(ctx, 'rpc.equip_card_back');
          return { equippedId: num(r.equippedId, DEFAULT_CARD_BACK_ID), backs: backs.length ? backs : [DEFAULT_CARD_BACK], available: true, canBuy, canEquip };
        },
        async (): Promise<CardBackCollection> => ({ equippedId: ONLY_DEFAULT.equippedId, backs: [...ONLY_DEFAULT.backs], available: false, canBuy: false, canEquip: false }),
      );
    },

    async equipCardBack(id) {
      await ctx.caps.prefer(
        'rpc.equip_card_back',
        'function',
        () => ctx.rpc('equip_card_back', { p_card_back_id: id }),
        async () => {
          if (id !== DEFAULT_CARD_BACK_ID) throw new DataError('unavailable', { message: 'Card backs cannot be changed yet.' });
        },
        // The 1.x stand-in is a no-op that cannot notice the lock-down: always ask the server first.
        { recheck: true },
      );
    },

    async buyCardBack(id) {
      return ctx.caps.prefer(
        'rpc.buy_card_back',
        'function',
        async () => {
          const r = obj(await ctx.rpc('buy_card_back', { p_card_back_id: id }));
          return { cardBack: cardBackRefFromJson(r.cardBack), goldBalance: numOrNull(r.goldBalance) };
        },
        async () => {
          throw new DataError('unavailable', { message: 'Card backs cannot be bought yet.' });
        },
        { recheck: true },
      );
    },
  };
}
