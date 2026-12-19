/**
 * Worlds for the WP-MENUS-B state gallery and the screen tests. Deterministic (seeded), so
 * screenshots of a scenario are comparable between look–compare–fix rounds.
 */
import { CARD_BACK_CATALOGUE } from '../../scene/cardBacks/catalog';
import type { CardBack, Challenge, HeroDef, PlayerChallenge } from '../../data';
import type { MatchRecordView } from '../../screens/profile/shared/dataExtras';
import type { BackendVersion, FakePlayer, FakeWorld } from './fakeServices';

/** Fixed clock of every scenario: Sat 19 Dec 2026, 15:30 local. */
export const SCENARIO_NOW = new Date(2026, 11, 19, 15, 30, 0).getTime();

export const HEROES: HeroDef[] = [
  { id: 1, name: 'Fire Mage', image: 'mage', health: 30, abilityName: 'Fireblast', abilityDescription: 'Deal 2 damage to enemy hero', abilityCost: 2 },
  { id: 2, name: 'Priest', image: 'priest', health: 30, abilityName: 'Lesser Heal', abilityDescription: 'Restore 2 health to your hero', abilityCost: 2 },
  { id: 3, name: 'Seer', image: 'seer', health: 30, abilityName: 'Fortune Draw', abilityDescription: 'Draw a random card from your deck', abilityCost: 2 },
  { id: 4, name: 'Defender', image: 'defender', health: 30, abilityName: 'Protect', abilityDescription: 'Give a random friendly minion Taunt', abilityCost: 2 },
  { id: 5, name: 'Warrior', image: 'warrior', health: 30, abilityName: 'Battle Command', abilityDescription: 'Give a random friendly minion +1 Attack', abilityCost: 2 },
  { id: 6, name: 'Frost Mage', image: 'frostmage', health: 30, abilityName: 'Frost Nova', abilityDescription: 'Freeze a random enemy minion', abilityCost: 2 },
];

export const CHALLENGES: Challenge[] = [
  { id: 1, name: 'Win Streak', description: 'Win 3 games in a row', rewardGold: 300, conditionType: 'win_streak', conditionValue: 3, resetPeriod: null },
  { id: 2, name: 'Daily Player', description: 'Play 5 games today', rewardGold: 100, conditionType: 'games_played', conditionValue: 5, resetPeriod: 'daily' },
  { id: 3, name: 'Weekly Champion', description: 'Win 10 games this week', rewardGold: 500, conditionType: 'games_won', conditionValue: 10, resetPeriod: 'weekly' },
  { id: 4, name: 'Weekly Player', description: 'Play 20 games this week', rewardGold: 300, conditionType: 'games_played', conditionValue: 20, resetPeriod: 'weekly' },
  { id: 6, name: 'Victory Marathon', description: 'Win 5 games in a row', rewardGold: 500, conditionType: 'win_streak', conditionValue: 5, resetPeriod: null },
];

/** Server texts of a30 (how to unlock). */
const UNLOCK: Record<string, Pick<CardBack, 'unlockType' | 'priceGold' | 'description'> & { target?: number }> = {
  'sanctum-seal': { unlockType: 'default', priceGold: null, description: 'Every player has it.' },
  'moonstone-ward': { unlockType: 'gold', priceGold: 400, description: 'Buy it in the Store for 400 gold.' },
  'frostglass-lattice': { unlockType: 'gold', priceGold: 600, description: 'Buy it in the Store for 600 gold.' },
  'ember-sigil': { unlockType: 'gold', priceGold: 800, description: 'Buy it in the Store for 800 gold.' },
  'ley-line-conduit': { unlockType: 'challenge', priceGold: null, description: 'Claim the reward of a daily challenge 7 times.', target: 7 },
  'astral-astrolabe': { unlockType: 'challenge', priceGold: null, description: 'Claim the reward of a weekly challenge 4 times.', target: 4 },
  'amethyst-eclipse': { unlockType: 'pack_drop', priceGold: null, description: 'A rare find inside card packs.' },
  'phoenix-pyre': { unlockType: 'pack_drop', priceGold: null, description: 'A rare find inside card packs.' },
  'crown-of-the-sanctum': { unlockType: 'milestone', priceGold: null, description: 'Win 100 games against Hard AI opponents.', target: 100 },
};

/** The nine backs; `owned` slugs are unlocked, `progress` sets counters (daily, weekly, hard AI). */
export function cardBacks(owned: readonly string[], progress: Partial<Record<string, number>> = {}): CardBack[] {
  return [...CARD_BACK_CATALOGUE]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((entry) => {
      const unlock = UNLOCK[entry.slug];
      const isOwned = unlock.unlockType === 'default' || owned.includes(entry.slug);
      return {
        id: entry.id,
        slug: entry.slug,
        name: entry.name,
        rarity: entry.rarity,
        unlockType: unlock.unlockType,
        priceGold: unlock.priceGold,
        description: unlock.description,
        owned: isOwned,
        unlockedAt: isOwned && unlock.unlockType !== 'default' ? new Date(SCENARIO_NOW - 9 * 86_400_000).toISOString() : null,
        source: isOwned ? (unlock.unlockType === 'default' ? 'default' : unlock.unlockType === 'gold' ? 'purchase' : unlock.unlockType) : null,
        progress: unlock.target ? { current: Math.min(unlock.target, progress[entry.slug] ?? 0), target: unlock.target } : null,
      } as CardBack;
    });
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const NAME_PARTS_A = ['Ash', 'Star', 'Moon', 'Frost', 'Ember', 'Rune', 'Void', 'Storm', 'Sun', 'Night', 'Iron', 'Gold', 'Hex', 'Ley', 'Mist', 'Thorn'];
const NAME_PARTS_B = ['weaver', 'caller', 'blade', 'warden', 'sage', 'fox', 'wing', 'heart', 'shard', 'smith', 'seer', 'born', 'drake', 'veil'];

/**
 * Other players. `sparse` mirrors the real 1.x database (2026-12, read-only check): ~158 profiles,
 * only 6 of them with 10 or more games.
 */
export function fakePlayers(count: number, seed = 7, sparse = false): FakePlayer[] {
  const r = rng(seed);
  const used = new Set<string>();
  const players: FakePlayer[] = [];
  for (let i = 0; i < count; i++) {
    let name: string;
    do {
      name = `${NAME_PARTS_A[Math.floor(r() * NAME_PARTS_A.length)]}${NAME_PARTS_B[Math.floor(r() * NAME_PARTS_B.length)]}${r() < 0.45 ? Math.floor(r() * 99) : ''}`;
    } while (used.has(name));
    used.add(name);
    const games = sparse ? (i < 6 ? 10 + Math.floor(r() * 50) : Math.floor(r() * r() * 10)) : Math.floor(r() ** 1.6 * 900);
    const skill = 0.3 + r() * 0.45;
    const draws = Math.floor(games * r() * 0.04);
    const wins = Math.floor((games - draws) * skill);
    const losses = games - draws - wins;
    players.push({
      username: name,
      rank: Math.max(0, 1000 + (wins - losses) * 25 + Math.floor(r() * 4) * 25),
      wins,
      losses,
      draws,
      heroId: r() < 0.9 ? 1 + Math.floor(r() * 6) : null,
      cardBackId: 1 + Math.floor(r() ** 2 * 9),
    });
  }
  return players;
}

const OPPONENTS = ['Starweaver', 'Moonblade42', 'Frostwarden', 'Emberfox', 'Runesage', 'Hexdrake7', 'Nightveil', 'Goldheart'];

/** `count` history rows, newest first, with every result / reason kind in the first rows. */
export function fakeHistory(count: number, seed = 11, now = SCENARIO_NOW): MatchRecordView[] {
  const r = rng(seed);
  const rows: MatchRecordView[] = [];
  let t = now - 40 * 60_000;
  for (let i = 0; i < count; i++) {
    const roll = r();
    const result = roll < 0.55 ? 'win' : roll < 0.95 ? 'loss' : 'draw';
    const mode = r() < 0.18 ? 'ai' : 'pvp';
    const ending = r();
    const endReason = ending < 0.8 ? 'heroDefeated' : ending < 0.93 ? 'surrender' : 'disconnect';
    const turns = 6 + Math.floor(r() * 18);
    const username = mode === 'ai' ? null : r() < 0.03 ? null : OPPONENTS[Math.floor(r() * OPPONENTS.length)];
    const rankDelta = mode === 'ai' ? null : result === 'win' ? 25 : result === 'loss' ? -25 : 0;
    const rankBefore = mode === 'ai' ? null : 1400 + Math.floor(r() * 80);
    rows.push({
      id: `m${i + 1}`,
      createdAt: new Date(t).toISOString(),
      opponentName: username,
      opponentId: username === null ? null : `p-${username}`,
      result,
      won: result === 'win',
      durationSeconds: turns * (40 + Math.floor(r() * 50)),
      endReason,
      turns,
      mode,
      aiDifficulty: mode === 'ai' ? (['easy', 'medium', 'hard'] as const)[Math.floor(r() * 3)] : null,
      heroId: 1,
      opponentHeroId: 1 + Math.floor(r() * 6),
      rankBefore,
      rankAfter: rankBefore === null || rankDelta === null ? null : rankBefore + rankDelta,
      rankDelta,
      gold: mode === 'ai' ? (result === 'win' ? 40 : result === 'draw' ? 15 : 0) : result === 'win' ? 50 : result === 'draw' ? 20 : 0,
      unlockedCardBacks: [],
      countsForStats: true,
      countsForRewards: true,
      rewardBlockedReason: null,
      excludedReason: null,
    });
    t -= (20 + Math.floor(r() * 600)) * 60_000;
  }
  // Every special case near the top (PARITY 90 + 2.0 reasons).
  const special: Partial<MatchRecordView>[] = [
    // The 100th Hard AI win unlocks the milestone back (the only back a game itself unlocks).
    { result: 'win', won: true, endReason: 'heroDefeated', mode: 'ai', aiDifficulty: 'hard', opponentName: null, opponentId: null, rankBefore: null, rankAfter: null, rankDelta: null, gold: 40, unlockedCardBacks: [{ id: 9, slug: 'crown-of-the-sanctum', name: 'Crown of the Sanctum', rarity: 'legendary' }] },
    { result: 'draw', won: false, endReason: 'heroDefeated', rankDelta: 0, gold: 20, mode: 'pvp' },
    { result: 'win', won: true, endReason: 'surrender', mode: 'pvp', turns: 2, rankDelta: 0, gold: 0, countsForStats: false, countsForRewards: false, rewardBlockedReason: 'opponent_left_early' },
    { result: 'loss', won: false, endReason: 'disconnect', mode: 'pvp', rankDelta: -25, gold: 0 },
    { result: 'win', won: true, endReason: 'heroDefeated', mode: 'pvp', rankDelta: 0, gold: 0, countsForStats: false, countsForRewards: false, rewardBlockedReason: 'same_opponent_cap' },
    { result: 'win', won: true, endReason: 'heroDefeated', mode: 'ai', aiDifficulty: 'hard', opponentName: null, opponentId: null, rankBefore: null, rankAfter: null, rankDelta: null, gold: 0, countsForRewards: false, rewardBlockedReason: 'ai_daily_cap' },
    { result: 'loss', won: false, endReason: 'surrender', mode: 'pvp', turns: 3, rankDelta: -25, gold: 0, countsForRewards: false, rewardBlockedReason: 'left_early' },
  ];
  special.forEach((patch, i) => {
    if (rows[i]) rows[i] = { ...rows[i], ...patch };
  });
  return rows;
}

function playerChallenge(challenge: Challenge, progress: number, rewardClaimed = false): PlayerChallenge {
  const period = challenge.resetPeriod === 'daily' ? 86_400_000 : challenge.resetPeriod === 'weekly' ? 7 * 86_400_000 : null;
  const lastReset = challenge.resetPeriod === 'daily' ? SCENARIO_NOW - 15.5 * 3600_000 : SCENARIO_NOW - 5.2 * 86_400_000;
  return {
    challenge,
    progress: Math.min(progress, challenge.conditionValue),
    completed: progress >= challenge.conditionValue,
    rewardClaimed,
    lastReset: challenge.resetPeriod ? new Date(lastReset).toISOString() : null,
    resetsAt: period === null ? null : new Date(lastReset + period).toISOString(),
  };
}

export interface ScenarioInput {
  backend?: BackendVersion;
  username?: string;
  rank?: number;
  wins?: number;
  losses?: number;
  draws?: number;
  heroId?: number | null;
  gold?: number;
  history?: number;
  players?: number;
  /** Real-world shape: few players, almost nobody with 10 games. */
  sparse?: boolean;
  owned?: string[];
  progress?: Partial<Record<string, number>>;
  equipped?: number;
  /** [challenge id, progress, claimed] */
  mine?: [number, number, boolean?][];
  /** Release lock-down: card-back buy / equip closed. */
  releaseLocked?: boolean;
}

export function makeWorld(input: ScenarioInput = {}): FakeWorld {
  const wins = input.wins ?? 0;
  const losses = input.losses ?? 0;
  const draws = input.draws ?? 0;
  return {
    backend: input.backend ?? '2.0',
    now: SCENARIO_NOW,
    profile: {
      id: 'me',
      username: input.username ?? 'Aurelia',
      rank: input.rank ?? 1000,
      wins,
      losses,
      draws,
      totalGames: wins + losses + draws,
      heroId: input.heroId === undefined ? 1 : input.heroId,
      cardBackId: input.equipped ?? 1,
      createdAt: new Date(SCENARIO_NOW - 200 * 86_400_000).toISOString(),
    },
    gold: input.gold ?? 100,
    heroes: structuredClone(HEROES),
    history: fakeHistory(input.history ?? 0),
    challenges: structuredClone(CHALLENGES),
    mine: (input.mine ?? []).map(([id, progress, claimed]) => playerChallenge(CHALLENGES.find((c) => c.id === id) ?? CHALLENGES[0], progress, claimed)),
    cardBacks: cardBacks(input.owned ?? [], input.progress),
    equippedCardBackId: input.equipped ?? 1,
    players: fakePlayers(input.players ?? (input.sparse ? 157 : 240), 7, input.sparse),
    minGamesForWinRate: 10,
    takenUsernames: ['Starweaver', 'Moonblade42', 'Frostwarden'],
    lastRenameAt: null,
    releaseLocked: input.releaseLocked ?? false,
  };
}

export type ScenarioId = 'veteran' | 'newPlayer' | 'sparse' | 'longNames' | 'legacy' | 'rich' | 'top' | 'locked';

export const SCENARIOS: Readonly<Record<ScenarioId, { label: string; input: ScenarioInput }>> = {
  veteran: {
    label: 'Veteran (2.0, 150 games)',
    input: {
      username: 'Aurelia',
      rank: 1475,
      wins: 412,
      losses: 318,
      draws: 9,
      heroId: 1,
      gold: 2350,
      history: 156,
      owned: ['moonstone-ward', 'ember-sigil'],
      progress: { 'ley-line-conduit': 5, 'astral-astrolabe': 1, 'crown-of-the-sanctum': 37 },
      equipped: 4,
      mine: [[2, 5], [3, 6], [1, 1]],
    },
  },
  newPlayer: { label: 'New player (0 games)', input: { username: 'Nova', heroId: null, gold: 100, history: 0, mine: [] } },
  sparse: {
    label: 'Real-world sparse (158 players, 4 games)',
    input: { username: 'Kestrel', rank: 1025, wins: 3, losses: 1, heroId: 5, gold: 420, history: 4, sparse: true, mine: [[2, 4]], progress: { 'ley-line-conduit': 1 } },
  },
  longNames: {
    label: '20-char names, big numbers',
    input: {
      username: 'Xx_Archmagister_99xX',
      rank: 98_475,
      wins: 1_234_567,
      losses: 987_654,
      draws: 4_321,
      heroId: 6,
      gold: 9_876_543,
      history: 30,
      owned: ['moonstone-ward', 'frostglass-lattice', 'ember-sigil', 'ley-line-conduit', 'astral-astrolabe', 'amethyst-eclipse', 'phoenix-pyre', 'crown-of-the-sanctum'],
      equipped: 9,
    },
  },
  legacy: { label: '1.x backend', input: { backend: '1.x', username: 'Aurelia', rank: 1225, wins: 61, losses: 52, heroId: 3, gold: 640, history: 40, mine: [[2, 3], [1, 3]] } },
  rich: { label: 'Rich, claimable', input: { username: 'Brannoc', rank: 1180, wins: 48, losses: 41, draws: 2, heroId: 4, gold: 12_400, history: 12, progress: { 'ley-line-conduit': 6, 'astral-astrolabe': 3, 'crown-of-the-sanctum': 99 }, mine: [[2, 5], [3, 10], [4, 20], [1, 3]] } },
  top: { label: 'Top of the board', input: { username: 'Seraphine', rank: 2950, wins: 890, losses: 170, draws: 12, heroId: 2, gold: 5400, history: 20, equipped: 2, owned: ['moonstone-ward'] } },
  locked: {
    label: 'Release lock-down (buy / equip closed)',
    input: { username: 'Aurelia', rank: 1475, wins: 412, losses: 318, draws: 9, gold: 2350, history: 30, owned: ['moonstone-ward', 'ember-sigil'], equipped: 4, mine: [[2, 5]], releaseLocked: true },
  },
};
