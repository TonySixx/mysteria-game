/**
 * OPT-IN live schema check — skipped unless `MYSTERIA_LIVE_SMOKE=1` (never set in gates or CI):
 *
 *   MYSTERIA_LIVE_SMOKE=1 npx vitest run src/data/supabase/live.smoke.test.ts
 *
 * Purpose: confirm that the real database's column names and value types still match the mappers
 * before the 2.0 migrations. It runs against the production project, so it is deliberately narrow:
 * - anonymous (publishable key from `.env`) — no sign-in, no test account, no service key;
 * - SELECTs only, on the public catalogue (cards, heroes, card_packs, challenges) and the
 *   leaderboard read the 1.x client already does (profiles) — no RPCs, no writes, no auth calls;
 * - about ten requests, once;
 * - it prints counts and column names only — never the URL, keys or any player row.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { RARITIES } from '../../domain/types';
import { env } from 'node:process';
import { afterAll, describe, expect, it } from 'vitest';
import { Capabilities } from './capabilities';
import { cardFromRow, challengeFromRow, heroFromRow, packFromRow } from './mappers';
import type { Row } from './raw';
import { createSupabaseServices } from './services';

const enabled = env.MYSTERIA_LIVE_SMOKE === '1';

type Kind = 'number' | 'string' | 'number?' | 'string?';

/** The columns each mapper reads, with the value type it expects (`?` = may be null). */
const SCHEMA: Record<'cards' | 'heroes' | 'card_packs' | 'challenges' | 'profiles', Record<string, Kind>> = {
  cards: { id: 'number', name: 'string', type: 'string', rarity: 'string', mana_cost: 'number', attack: 'number?', health: 'number?', effect: 'string?', image: 'string?' },
  heroes: { id: 'number', name: 'string', image: 'string?', ability_name: 'string?', ability_description: 'string?', ability_cost: 'number?' },
  card_packs: { id: 'number', name: 'string', description: 'string?', price: 'number', image: 'string?' },
  challenges: { id: 'number', name: 'string', description: 'string?', reward_gold: 'number', condition_type: 'string', condition_value: 'number', reset_period: 'string?' },
  profiles: { id: 'string', username: 'string', rank: 'number', wins: 'number', losses: 'number', total_games: 'number' },
};

const report: string[] = [];

function kindProblems(table: keyof typeof SCHEMA, list: Row[]): string[] {
  const problems = new Set<string>();
  for (const row of list) {
    for (const [column, kind] of Object.entries(SCHEMA[table])) {
      if (!(column in row)) problems.add(`${table}.${column} is missing`);
      const value = row[column];
      const base = kind.replace('?', '');
      if (value === null ? !kind.endsWith('?') : typeof value !== base) problems.add(`${table}.${column}: expected ${kind}, got ${value === null ? 'null' : typeof value}`);
    }
  }
  return [...problems];
}

async function select(db: SupabaseClient, table: keyof typeof SCHEMA, limit?: number): Promise<Row[]> {
  const query = db.from(table).select('*');
  const { data, error } = await (limit ? query.limit(limit) : query);
  if (error) throw new Error(`${table}: ${error.code ?? ''} ${error.message}`);
  const list = (data ?? []) as Row[];
  report.push(`${table}: ${limit ? `sample of ${list.length}` : `${list.length} rows`}; columns: ${Object.keys(list[0] ?? {}).sort().join(', ')}`);
  return list;
}

describe.skipIf(!enabled)('live schema (opt-in, anonymous, read-only)', () => {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  const db = () => {
    if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set (.env)');
    return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  };
  const client = enabled ? db() : (null as unknown as SupabaseClient);

  afterAll(() => {
    console.info(`live schema smoke:\n  ${report.join('\n  ')}`);
  });

  it('cards match cardFromRow', async () => {
    const list = await select(client, 'cards');
    expect(list.length).toBeGreaterThan(0);
    expect(kindProblems('cards', list)).toEqual([]);
    const mapped = list.map(cardFromRow);
    expect(mapped.filter((c) => !['unit', 'spell', 'secret'].includes(c.type) || !Number.isFinite(c.manaCost))).toEqual([]);
    const rarities = new Set(list.map((r) => String(r.rarity).toLowerCase()));
    report.push(`cards: types ${[...new Set(list.map((r) => String(r.type)))].sort().join('/')}; rarities ${[...rarities].sort().join('/')}`);
    expect([...rarities].filter((r) => !(RARITIES as readonly string[]).includes(r))).toEqual([]);
    expect(mapped.filter((c) => c.rarity === null)).toEqual([]);
  });

  it('heroes match heroFromRow', async () => {
    const list = await select(client, 'heroes');
    expect(list.length).toBeGreaterThan(0);
    expect(kindProblems('heroes', list)).toEqual([]);
    expect(list.map(heroFromRow).every((h) => h.name.length > 0 && Number.isFinite(h.abilityCost))).toBe(true);
  });

  it('card packs match packFromRow', async () => {
    const list = await select(client, 'card_packs');
    expect(kindProblems('card_packs', list)).toEqual([]);
    expect(list.map(packFromRow).every((p) => Number.isFinite(p.price))).toBe(true);
  });

  it('challenges match challengeFromRow', async () => {
    const list = await select(client, 'challenges');
    expect(kindProblems('challenges', list)).toEqual([]);
    const mapped = list.map(challengeFromRow);
    report.push(`challenges: reset periods ${[...new Set(list.map((r) => String(r.reset_period)))].sort().join('/')}; conditions ${[...new Set(mapped.map((c) => c.conditionType))].sort().join('/')}`);
  });

  it('the 1.x leaderboard read maps (profiles, no sign-in)', async () => {
    const [sample] = await select(client, 'profiles', 1);
    expect(kindProblems('profiles', sample ? [sample] : [])).toEqual([]);
    const caps = new Capabilities();
    caps.markAbsent('view.leaderboard'); // before a70: read exactly what the 1.x client reads
    if (sample && 'draws' in sample) caps.markPresent('column.profiles.draws');
    else caps.markAbsent('column.profiles.draws');
    const services = createSupabaseServices(client, caps);
    const byRank = await services.leaderboard.getLeaderboard({ sort: 'rank' });
    expect(byRank.entries.length).toBeGreaterThan(0);
    expect(byRank.entries.every((e, i) => e.position === i + 1 && Number.isFinite(e.rank) && !e.isMe)).toBe(true);
    const byRate = await services.leaderboard.getLeaderboard({ sort: 'winRate' });
    expect(byRate.entries.every((e) => e.winRate !== null && e.totalGames >= byRate.minGamesForWinRate)).toBe(true);
    report.push(`leaderboard (1.x path): ${byRank.totalPlayers} players, ${byRank.entries.length} by rank, ${byRate.entries.length} with ≥ ${byRate.minGamesForWinRate} games; draws column ${caps.state('column.profiles.draws')}`);
  });
});
