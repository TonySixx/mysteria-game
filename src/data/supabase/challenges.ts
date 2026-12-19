import { DataError } from '../errors';
import { challengeBoard } from '../rules';
import type { ChallengeService } from '../services';
import type { ChallengeClaim, PlayerChallenge } from '../types';
import type { DataContext } from './context';
import { cardBackRefFromJson, challengeFromRow, playerChallengeFromRow } from './mappers';
import { num, numOrNull, obj, rows, run, type Row } from './raw';

const notClaimable = () => new DataError('validation', { message: 'This challenge is not completed yet, or its reward was already claimed.' });

export function createChallengeService(ctx: DataContext): ChallengeService {
  const { db } = ctx;

  async function getMyChallenges(): Promise<PlayerChallenge[]> {
    return ctx.caps.prefer(
      'rpc.get_my_challenges',
      'function',
      async () => rows(await ctx.rpc('get_my_challenges')).map(playerChallengeFromRow),
      // TRANSITIONAL: 1.x RPC taking the player id (it also resets expired daily/weekly rows).
      async () => rows(await ctx.rpc('get_player_challenges', { p_player_id: await ctx.uid() })).map(playerChallengeFromRow),
    );
  }

  async function claimTransitional(challengeId: number): Promise<ChallengeClaim> {
    const uid = await ctx.uid();
    // TRANSITIONAL. The conditional UPDATE is the claim lock: of two parallel claims only one
    // flips `reward_claimed`, so `award_challenge_completion` (1.x, pays without checking)
    // runs at most once per completion.
    const locked = rows(
      await run(
        db
          .from('player_challenges')
          .update({ reward_claimed: true })
          .eq('player_id', uid)
          .eq('challenge_id', challengeId)
          .eq('completed', true)
          .eq('reward_claimed', false)
          .select('challenge_id, challenge:challenges(reward_gold, reset_period)'),
      ),
    );
    if (locked.length === 0) throw notClaimable();
    const challenge = obj(locked[0].challenge);
    try {
      await ctx.rpc('award_challenge_completion', { p_player_id: uid, p_challenge_id: challengeId });
    } catch (error) {
      // Not paid: release the lock so the player can try again.
      await run(db.from('player_challenges').update({ reward_claimed: false }).eq('player_id', uid).eq('challenge_id', challengeId)).catch(() => undefined);
      throw error;
    }
    if (challenge.reset_period === null || challenge.reset_period === undefined) {
      // Unlimited challenges can be accepted again once paid (1.x behaviour; claim_challenge does the same).
      await run(db.from('player_challenges').delete().eq('player_id', uid).eq('challenge_id', challengeId)).catch(() => undefined);
    }
    const wallet = await run<Row | null>(db.from('player_currency').select('gold_amount').eq('player_id', uid).maybeSingle()).catch(() => null);
    return { challengeId, gold: num(challenge.reward_gold), goldBalance: wallet ? num(wallet.gold_amount) : null, unlockedCardBacks: [] };
  }

  return {
    getMyChallenges,

    async getBoard() {
      const [all, mine] = await Promise.all([run(db.from('challenges').select('*').order('id')), getMyChallenges()]);
      return challengeBoard(rows(all).map(challengeFromRow), mine);
    },

    async accept(challengeId) {
      await ctx.caps.prefer(
        'rpc.accept_challenge',
        'function',
        () => ctx.rpc('accept_challenge', { p_challenge_id: challengeId }),
        async () => {
          // TRANSITIONAL: own-row insert (1.x RLS). Duplicate → 23505 → "already accepted".
          await run(db.from('player_challenges').insert({ player_id: await ctx.uid(), challenge_id: challengeId, progress: 0, completed: false, reward_claimed: false }));
        },
      );
    },

    async claim(challengeId) {
      return ctx.caps.prefer(
        'rpc.claim_challenge',
        'function',
        async () => {
          const r = obj(await ctx.rpc('claim_challenge', { p_challenge_id: challengeId }));
          return {
            challengeId: num(r.challengeId, challengeId),
            gold: num(r.gold),
            goldBalance: numOrNull(r.goldBalance),
            unlockedCardBacks: rows(r.unlockedCardBacks).map(cardBackRefFromJson),
          };
        },
        () => claimTransitional(challengeId),
      );
    },
  };
}
