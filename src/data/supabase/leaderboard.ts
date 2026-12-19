/**
 * Leaderboard.
 *
 * 2.0: the read-only view `public.leaderboard` (server migration a70): public profile fields,
 * `win_rate` (NULL below 10 games) and server-computed positions for the rank, wins and
 * win-rate orders — shown as they are, never recomputed.
 *
 * `me` is the signed-in player's own view row (server position); `null` before a70.
 *
 * TRANSITIONAL (before a70): the public `profiles` table. Columns are ordered by the database;
 * win rate is not a column there, so the client reads every profile with at least
 * `LEADERBOARD_MIN_GAMES` games (paged, 1000 per request; ~160 players today) and orders them
 * with the view's tie-breaks.
 */
import type { LeaderboardService } from '../services';
import type { LeaderboardEntry, LeaderboardQuery, LeaderboardSort } from '../types';
import type { DataContext } from './context';
import { num, numOrNull, rows, run, runWithCount, str, type Row } from './raw';

export const LEADERBOARD_SIZE = 100;
/** Same threshold as the view (`MIN_GAMES` in a70). */
export const LEADERBOARD_MIN_GAMES = 10;
const PAGE = 1000;
const MAX_ROWS = 20_000;

const COLUMNS = 'id, username, rank, wins, losses, draws, total_games, hero_id';
const COLUMNS_1X = 'id, username, rank, wins, losses, total_games, hero_id';

const ORDER_COLUMN: Record<Exclude<LeaderboardSort, 'winRate'>, string> = {
  rank: 'rank',
  wins: 'wins',
  losses: 'losses',
  totalGames: 'total_games',
  username: 'username',
};

/** View columns with a server-computed position. */
const POSITION_COLUMN: Partial<Record<LeaderboardSort, string>> = { rank: 'rank_position', wins: 'wins_position', winRate: 'win_rate_position' };

function games(r: Row): number {
  return Math.max(num(r.wins) + num(r.losses) + num(r.draws), num(r.total_games));
}

/** Wins per game from `LEADERBOARD_MIN_GAMES` games on, else `null` (as the view). */
export function winRate(r: Row): number | null {
  const played = games(r);
  return played >= LEADERBOARD_MIN_GAMES ? Math.round((num(r.wins) / played) * 10_000) / 10_000 : null;
}

function entry(r: Row, position: number | null, me: string | null, rate: number | null): LeaderboardEntry {
  return {
    position,
    username: str(r.username),
    rank: num(r.rank),
    wins: num(r.wins),
    losses: num(r.losses),
    draws: num(r.draws),
    totalGames: games(r),
    winRate: rate,
    heroId: numOrNull(r.hero_id),
    cardBackId: numOrNull(r.card_back_id),
    isMe: me !== null && r.id === me,
  };
}

/** The view's win-rate order: rate desc, games desc, points desc, id. */
export function compareWinRate(a: Row, b: Row): number {
  return (winRate(b) ?? -1) - (winRate(a) ?? -1) || games(b) - games(a) || num(b.rank) - num(a.rank) || str(a.id).localeCompare(str(b.id));
}

const defaultAscending = (q: LeaderboardQuery) => (q.direction ?? (q.sort === 'username' ? 'asc' : 'desc')) === 'asc';

export function createLeaderboardService(ctx: DataContext): LeaderboardService {
  const { db } = ctx;

  async function count(table: 'leaderboard' | 'profiles'): Promise<number> {
    const { count: n } = await runWithCount(db.from(table).select('id', { count: 'exact', head: true }));
    return n ?? 0;
  }

  async function fromView(query: LeaderboardQuery, me: string | null) {
    const position = POSITION_COLUMN[query.sort];
    const ascending = defaultAscending(query);
    const ranked = position !== undefined && !ascending;
    const base = () => {
      const request = db.from('leaderboard').select('*');
      return query.sort === 'winRate' ? request.not('win_rate', 'is', null) : request;
    };
    // Positions count from the top, so "descending by rank" is ascending by position.
    const list = position
      ? base().order(position, { ascending: !ascending })
      : base().order(ORDER_COLUMN[query.sort as Exclude<LeaderboardSort, 'winRate'>], { ascending }).order('rank_position', { ascending: true });
    const [top, total, mine] = await Promise.all([
      run(list.limit(LEADERBOARD_SIZE)),
      count('leaderboard'),
      // The player's own row with the server's position (also outside the top 100).
      me && ranked ? run<Row | null>(base().eq('id', me).maybeSingle()) : Promise.resolve(null),
    ]);
    const toEntry = (r: Row) => entry(r, ranked ? numOrNull(r[position]) : null, me, numOrNull(r.win_rate));
    const entries = rows(top).map(toEntry);
    const own = mine ? toEntry(mine) : (entries.find((e) => e.isMe) ?? null);
    return { entries, me: own, totalPlayers: total, minGamesForWinRate: LEADERBOARD_MIN_GAMES };
  }

  async function fromProfiles(query: LeaderboardQuery, me: string | null) {
    const select = (await ctx.caps.has('column.profiles.draws', 'column', () => run(db.from('profiles').select('draws').limit(1)))) ? COLUMNS : COLUMNS_1X;
    const ascending = defaultAscending(query);
    if (query.sort === 'winRate') {
      const eligible: Row[] = [];
      for (let from = 0; from < MAX_ROWS; from += PAGE) {
        const page = rows(await run(db.from('profiles').select(select).gte('total_games', LEADERBOARD_MIN_GAMES).order('id').range(from, from + PAGE - 1)));
        eligible.push(...page);
        if (page.length < PAGE) break;
      }
      const ordered = eligible.filter((r) => winRate(r) !== null).sort(compareWinRate);
      const positioned = ordered.map((r, i) => ({ r, position: ascending ? null : i + 1 }));
      const chosen = (ascending ? positioned.reverse() : positioned).slice(0, LEADERBOARD_SIZE);
      return { entries: chosen.map(({ r, position }) => entry(r, position, me, winRate(r))), me: null, totalPlayers: await count('profiles'), minGamesForWinRate: LEADERBOARD_MIN_GAMES };
    }
    const list = rows(
      await run(
        db
          .from('profiles')
          .select(select)
          .order(ORDER_COLUMN[query.sort], { ascending })
          .order('rank', { ascending: false })
          .order('username', { ascending: true })
          .limit(LEADERBOARD_SIZE),
      ),
    );
    // Row numbers are places only for rank and wins, high → low.
    const ranked = (query.sort === 'rank' || query.sort === 'wins') && !ascending;
    return { entries: list.map((r, i) => entry(r, ranked ? i + 1 : null, me, winRate(r))), me: null, totalPlayers: await count('profiles'), minGamesForWinRate: LEADERBOARD_MIN_GAMES };
  }

  return {
    async getLeaderboard(query) {
      const me = await ctx.maybeUid().catch(() => null);
      return ctx.caps.prefer(
        'view.leaderboard',
        'table',
        () => fromView(query, me),
        () => fromProfiles(query, me),
      );
    },
  };
}
