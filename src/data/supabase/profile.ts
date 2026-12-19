import { DataError } from '../errors';
import { usernameProblem, USERNAME_PROBLEM_MESSAGES } from '../rules';
import type { ProfileService } from '../services';
import type { MatchRecord, Page, Profile } from '../types';
import { loadAccount } from './account';
import type { DataContext } from './context';
import { matchFromHistoryJson, matchFromRow, profileFromRow } from './mappers';
import { obj, rows, run, runWithCount, str, type Row } from './raw';

/** `get_my_match_history` caps `p_size` at 50. */
const HISTORY_RPC_MAX_SIZE = 50;

const HISTORY_BASE =
  'id, created_at, player_id, opponent_id, winner_id, game_duration, player:profiles!game_history_player_id_fkey(username), opponent:profiles!game_history_opponent_id_fkey(username)';

export function createProfileService(ctx: DataContext): ProfileService {
  const { db } = ctx;

  async function historyPage(uid: string, columns: string, from: number, to: number) {
    return runWithCount<Row[]>(
      db
        .from('game_history')
        .select(columns, { count: 'exact' })
        .or(`player_id.eq.${uid},opponent_id.eq.${uid}`)
        .order('created_at', { ascending: false })
        .range(from, to),
    );
  }

  /** 1.x `game_history` (PvP only); `end_reason` and `turns` from migration a60. */
  async function legacyHistory(index: number, pageSize: number): Promise<Page<MatchRecord>> {
    const uid = await ctx.uid();
    const size = Math.max(1, Math.min(100, Math.floor(pageSize)));
    const from = index * size;
    const to = from + size - 1;
    const { data, count } = await ctx.caps.prefer(
      'column.game_history.end_reason',
      'column',
      () => historyPage(uid, `${HISTORY_BASE}, end_reason, turns`, from, to),
      () => historyPage(uid, HISTORY_BASE, from, to), // TRANSITIONAL: before migration a60
    );
    const items: MatchRecord[] = rows(data).map((r) => matchFromRow(r, uid));
    const total = count ?? from + items.length;
    return { items, total, hasMore: from + items.length < total };
  }

  return {
    getMyAccount: () => loadAccount(ctx),

    async getMyProfile(): Promise<Profile> {
      const uid = await ctx.uid();
      const row = await run<Row | null>(db.from('profiles').select('*').eq('id', uid).maybeSingle());
      if (row) return profileFromRow(row);
      // No profile yet (half-finished sign-up): complete the account, which creates it.
      return (await loadAccount(ctx)).profile;
    },

    async getMatchHistory(page, pageSize) {
      const index = Math.max(0, Math.floor(page));
      return ctx.caps.prefer(
        'rpc.get_my_match_history',
        'function',
        async () => {
          // 2.0 (a60): PvP and AI games with rank, gold and reward details; pages are 1-based there.
          const size = Math.max(1, Math.min(HISTORY_RPC_MAX_SIZE, Math.floor(pageSize)));
          const answer = obj(await ctx.rpc('get_my_match_history', { p_page: index + 1, p_size: size }));
          const items = (Array.isArray(answer.games) ? answer.games : []).map(matchFromHistoryJson);
          const total = typeof answer.total === 'number' ? answer.total : index * size + items.length;
          return { items, total, hasMore: index * size + items.length < total };
        },
        () => legacyHistory(index, pageSize), // TRANSITIONAL: before a60 (1.x PvP games only)
      );
    },

    async setHero(heroId) {
      await ctx.caps.prefer(
        'rpc.set_hero',
        'function',
        () => ctx.rpc('set_hero', { p_hero_id: heroId }),
        async () => {
          // TRANSITIONAL: own-row update allowed by the 1.x policy (filter, not a parameter);
          // removed by b20. An unknown hero id fails on the foreign key.
          const uid = await ctx.uid();
          const updated = rows(await run(db.from('profiles').update({ hero_id: heroId }).eq('id', uid).select('id')));
          if (updated.length === 0) throw new DataError('notFound', { message: 'Your profile could not be found. Please log in again.' });
        },
      );
    },

    async setUsername(username) {
      const name = username.trim();
      const problem = usernameProblem(name);
      if (problem) throw new DataError('validation', { message: USERNAME_PROBLEM_MESSAGES[problem], details: { field: 'username', problem } });
      return ctx.caps.prefer(
        'rpc.set_username',
        'function',
        async () => str(obj(await ctx.rpc('set_username', { p_username: name })).username, name),
        async () => {
          // No 1.x rename exists (the reserved-name and cooldown rules need the server).
          throw new DataError('unavailable', { message: 'Changing your username is not available yet.' });
        },
      );
    },
  };
}
