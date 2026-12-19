/**
 * What the backend offers right now (review L6, M2), so screens can disable a button up front.
 *
 * Card backs are a 2.0 feature (a30); `buy_card_back` / `equip_card_back` are opened to players
 * by the release lock-down (b20). They are NOT probed by calling them (QA D2: a probe call that
 * the function refuses is a failed HTTP request in every player's console): with the card-back
 * schema there (`get_my_card_backs`, a harmless read the screens make anyway) they count as open
 * unless a real call was refused — `cosmetics.ts` then remembers them as closed (permission
 * denied / not found) and reports "cannot be bought / changed yet". A 1.x backend has no
 * card backs, so both stay closed there.
 */
import type { FeatureService } from '../services';
import type { DataContext } from './context';

type CardBackAction = 'rpc.buy_card_back' | 'rpc.equip_card_back';

/** Open unless a real call was refused; needs the card-back schema (known, or learned by a read). */
async function cardBackActionOpen(ctx: DataContext, name: CardBackAction): Promise<boolean> {
  const known = ctx.caps.state(name);
  if (known !== 'unknown') return known === 'present';
  return ctx.caps.has('rpc.get_my_card_backs', 'function', () => ctx.rpc('get_my_card_backs'));
}

/** After `get_my_card_backs` answered: the schema is there, so only a remembered refusal closes it. */
export const cardBackActionOpenNow = (ctx: DataContext, name: CardBackAction): boolean => ctx.caps.state(name) !== 'absent';

export const canBuyCardBacks = (ctx: DataContext) => cardBackActionOpen(ctx, 'rpc.buy_card_back');
export const canEquipCardBacks = (ctx: DataContext) => cardBackActionOpen(ctx, 'rpc.equip_card_back');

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
