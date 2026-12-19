/**
 * Card backs (BACKEND-DESIGN §5, migration a30). There is no 1.x equivalent: until the RPCs are
 * deployed (and granted to clients) every player has exactly the default back, equipping it
 * is a no-op, and buying reports "not available yet".
 */
import { DataError } from '../errors';
import type { CosmeticsService } from '../services';
import type { CardBackCollection } from '../types';
import type { DataContext } from './context';
import { cardBackFromJson, cardBackRefFromJson, DEFAULT_CARD_BACK, DEFAULT_CARD_BACK_ID } from './mappers';
import { num, numOrNull, obj, rows } from './raw';

const ONLY_DEFAULT: CardBackCollection = { equippedId: DEFAULT_CARD_BACK_ID, backs: [DEFAULT_CARD_BACK] };

export function createCosmeticsService(ctx: DataContext): CosmeticsService {
  return {
    async getMyCardBacks() {
      return ctx.caps.prefer(
        'rpc.get_my_card_backs',
        'function',
        async () => {
          const r = obj(await ctx.rpc('get_my_card_backs'));
          const backs = rows(r.backs).map(cardBackFromJson);
          return { equippedId: num(r.equippedId, DEFAULT_CARD_BACK_ID), backs: backs.length ? backs : [DEFAULT_CARD_BACK] };
        },
        async () => ({ equippedId: ONLY_DEFAULT.equippedId, backs: [...ONLY_DEFAULT.backs] }),
      );
    },

    async equipCardBack(id) {
      await ctx.caps.prefer(
        'rpc.equip_card_back',
        'function',
        () => ctx.rpc('equip_card_back', { p_card_back_id: id }),
        async () => {
          if (id !== DEFAULT_CARD_BACK_ID) throw new DataError('validation', { message: "You haven't unlocked this card back yet." });
        },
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
      );
    },
  };
}
