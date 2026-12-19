/**
 * Leaderboard over the public `profiles` table.
 *
 * Columns that exist in the table are ordered by the database. Win rate is not a column: the
 * database cannot order by it for clients today, so the client reads EVERY profile with at
 * least `LEADERBOARD_MIN_GAMES` games (paged, 1000 rows per request; ~160 players today) and
 * orders them itself. Wanted from the backend: a `win_rate` column or a leaderboard RPC/view
 * with the same threshold, so this becomes one ordered query.
 */
import type { LeaderboardService } from '../services';
import type { LeaderboardEntry, LeaderboardSort } from '../types';
import type { DataContext } from './context';
import { num, rows, run, runWithCount, str, type Row } from './raw';

export const LEADERBOARD_SIZE = 100;
/** Players need this many finished games to be ranked by win rate (fewer = noise at 100 %). */
export const LEADERBOARD_MIN_GAMES = 10;
const PAGE = 1000;
const MAX_ROWS = 20_000;

const COLUMNS = 'id, username, rank, wins, losses, draws, total_games';
const COLUMNS_1X = 'id, username, rank, wins, losses, total_games';

const ORDER_COLUMN: Record<Exclude<LeaderboardSort, 'winRate'>, string> = {
  rank: 'rank',
  wins: 'wins',
  losses: 'losses',
  totalGames: 'total_games',
  username: 'username',
};

function games(r: Row): number {
  const played = num(r.wins) + num(r.losses) + num(r.draws);
  return Math.max(played, num(r.total_games));
}

export function winRate(r: Row): number {
  const played = games(r);
  return played > 0 ? num(r.wins) / played : 0;
}

function entry(r: Row, position: number, me: string | null): LeaderboardEntry {
  return {
    position,
    username: str(r.username),
    rank: num(r.rank),
    wins: num(r.wins),
    losses: num(r.losses),
    draws: num(r.draws),
    totalGames: games(r),
    winRate: winRate(r),
    isMe: me !== null && r.id === me,
  };
}

/** Win-rate order: rate, then more games, then points, then name — stable for equal rates. */
export function compareWinRate(a: Row, b: Row): number {
  return winRate(b) - winRate(a) || games(b) - games(a) || num(b.rank) - num(a.rank) || str(a.username).localeCompare(str(b.username));
}

export function createLeaderboardService(ctx: DataContext): LeaderboardService {
  const { db } = ctx;

  const columns = () =>
    ctx.caps.has('column.profiles.draws', 'column', () => run(db.from('profiles').select('draws').limit(1))).then((has) => (has ? COLUMNS : COLUMNS_1X));

  async function totalPlayers(): Promise<number> {
    const { count } = await runWithCount(db.from('profiles').select('id', { count: 'exact', head: true }));
    return count ?? 0;
  }

  async function eligibleForWinRate(select: string): Promise<Row[]> {
    const all: Row[] = [];
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const page = rows(
        await run(
          db
            .from('profiles')
            .select(select)
            .gte('total_games', LEADERBOARD_MIN_GAMES)
            .order('id')
            .range(from, from + PAGE - 1),
        ),
      );
      all.push(...page);
      if (page.length < PAGE) break;
    }
    return all;
  }

  return {
    async getLeaderboard({ sort, direction }) {
      const select = await columns();
      const [me, total] = await Promise.all([ctx.maybeUid().catch(() => null), totalPlayers()]);
      let list: Row[];
      if (sort === 'winRate') {
        const ordered = (await eligibleForWinRate(select)).sort(compareWinRate);
        list = (direction === 'asc' ? ordered.reverse() : ordered).slice(0, LEADERBOARD_SIZE);
      } else {
        const ascending = (direction ?? (sort === 'username' ? 'asc' : 'desc')) === 'asc';
        list = rows(
          await run(
            db
              .from('profiles')
              .select(select)
              .order(ORDER_COLUMN[sort], { ascending })
              .order('rank', { ascending: false })
              .order('username', { ascending: true })
              .limit(LEADERBOARD_SIZE),
          ),
        );
      }
      return { entries: list.map((r, i) => entry(r, i + 1, me)), totalPlayers: total, minGamesForWinRate: LEADERBOARD_MIN_GAMES };
    },
  };
}
