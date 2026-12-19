/**
 * What the backend offers right now (review L6, M2), so screens can disable a button up front.
 *
 * Card-back purchases and equipping only work once the lock-down migration (b20) grants
 * `buy_card_back` / `equip_card_back`. Whether a function is callable is learned without
 * side effects: it is called with card back id 0, which every version refuses with
 * `unknown_card_back` before touching anything; "permission denied" / "not found" means closed.
 */
import type { FeatureService } from '../services';
import type { DataContext } from './context';
import { SupabaseFailure } from './raw';

/** A call that proves the function runs for this user: only an error raised inside it (P0001) counts as "open". */
function probe(ctx: DataContext, fn: string, args: Record<string, unknown>) {
  return async () => {
    try {
      await ctx.rpc(fn, args);
    } catch (error) {
      if (error instanceof SupabaseFailure && error.raw.code === 'P0001') return;
      throw error;
    }
  };
}

export const canBuyCardBacks = (ctx: DataContext) => ctx.caps.has('rpc.buy_card_back', 'function', probe(ctx, 'buy_card_back', { p_card_back_id: 0 }));
export const canEquipCardBacks = (ctx: DataContext) => ctx.caps.has('rpc.equip_card_back', 'function', probe(ctx, 'equip_card_back', { p_card_back_id: 0 }));

export function createFeatureService(ctx: DataContext): FeatureService {
  return {
    async getFeatures() {
      const [buyCardBacks, equipCardBacks, changeUsername] = await Promise.all([
        canBuyCardBacks(ctx),
        canEquipCardBacks(ctx),
        ctx.caps.has('rpc.set_username', 'function', () => ctx.rpc('check_username', { p_username: 'probe' })),
      ]);
      return { buyPacks: true, claimChallenges: true, buyCardBacks, equipCardBacks, changeUsername };
    },
    legalRecord() {
      const state = ctx.caps.state('rpc.ensure_my_profile');
      return state === 'present' ? 'server' : state === 'absent' ? 'metadata' : 'unknown';
    },
  };
}
