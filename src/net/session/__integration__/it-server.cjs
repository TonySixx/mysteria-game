'use strict';
// Real-socket integration server for the client's net layer (WP-NET): the REAL game server
// (meta/app.js: handshake, token checks, session takeover, rate limits, GameManager) on a local
// port, with in-memory providers instead of the database. No .env, no Supabase, no network
// beyond localhost. Tokens are HS256 JWTs signed with IT_JWT_SECRET (made up, ≥ 32 characters),
// minted by the client test (./integration.test.ts) with the same secret.
//
//   IT_JWT_SECRET=<random, 32+ chars> node src/net/session/__integration__/it-server.cjs <mysteria-server checkout> [port]
//
// Prints "IT-SERVER READY <url> pid <pid>" when it listens; stops on SIGINT/SIGTERM.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const SRV = path.resolve(process.argv[2] || '.');
const PORT = Number(process.argv[3] || 3213);
const SECRET = process.env.IT_JWT_SECRET || '';
if (SECRET.length < 32) {
  console.error('IT_JWT_SECRET must be set (at least 32 characters)');
  process.exit(2);
}
const req = (p) => require(path.join(SRV, p));

const { loadConfig } = req('meta/config');
const { createGameServer } = req('meta/app');
const GameManager = req('GameManager');
const snapshot = req('game/ai/cardSnapshot.json');
const { snapshotCatalog } = req('game/ai/catalog');
const { TUNED_DECKS } = req('game/ai/decks');
const { HEROES } = req('game/ai/heroes');

const SUPABASE_URL = 'http://127.0.0.1:54321'; // never contacted: the providers below answer
const NAMES = new Map(); // userId -> username (first 8 characters of the id unless told)

// Hero and tuned deck per user: an id starting with "0000000<k>" plays hero k of HEROES (see
// itHelpers.heroUser), any other id the Warrior.
const HERO_KEYS = Object.keys(HEROES);
const heroOf = (userId) => {
  const m = /^0000000(\d)/.exec(userId);
  return m ? HERO_KEYS[Number(m[1]) % HERO_KEYS.length] : 'warrior';
};
const deckRows = (key) => Object.entries(TUNED_DECKS[key].cards).map(([name, quantity]) => ({ ...snapshotCatalog.byName.get(name), quantity }));
const sideOf = (result, key) => ({
  playerId: result[key],
  result: result.outcome === 'draw' ? 'draw' : result.outcome === key ? 'win' : 'loss',
  gold: result.outcome === key ? 50 : 0,
  goldBalance: 1000,
  countsForRewards: true,
  rewardBlockedReason: null,
  ...(result.mode === 'pvp' ? { rankBefore: 1000, rankAfter: 1000, rankDelta: 0 } : {}),
  completedChallenges: [],
  challengeProgress: [],
  unlockedCardBacks: [],
});
const memory = {
  loadoutProvider: {
    async get(userId) {
      return {
        ok: true,
        error: null,
        userId,
        username: NAMES.get(userId) || `it_${userId.slice(0, 8)}`,
        rank: 1000,
        hero: HEROES[heroOf(userId)],
        cardBack: { id: 1, slug: 'sanctum-seal', name: 'Sanctum Seal', rarity: 'common' },
        deck: { id: 1, name: 'Deck', source: 'active', problem: null, total: 30, cards: deckRows(heroOf(userId)) },
      };
    },
  },
  matchRecorder: {
    async record(result) {
      return { gameId: result.gameId, mode: result.mode, outcome: result.outcome, duplicate: false, player1: sideOf(result, 'player1'), player2: result.player2 ? sideOf(result, 'player2') : null };
    },
  },
  profileProvider: { async get(userId) { return { userId, username: NAMES.get(userId) || `it_${userId.slice(0, 8)}`, rank: 1000 }; } },
  catalogProvider: { async getCards() { return snapshot; } },
};

class InMemoryGameManager extends GameManager {
  constructor(io, options) {
    super(io, { ...options, ...memory });
    this.aiPace = 0.15; // quick AI turns for the test
  }
}

// A database stand-in for the meta layer's own start-up checks: every query and RPC answers
// "not there", so the capabilities stay unknown and nothing is recorded through it.
function absentDatabase() {
  const missing = { data: null, error: { code: 'PGRST205', message: 'not available in the integration server' }, status: 404 };
  const builder = () => {
    const b = { then: (resolve, reject) => Promise.resolve(missing).then(resolve, reject), abortSignal: () => b };
    for (const name of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'order', 'limit', 'maybeSingle', 'single', 'gte', 'lte']) b[name] = () => b;
    return b;
  };
  return { from: builder, rpc: () => builder(), schema: () => ({ from: builder, rpc: () => builder() }) };
}

async function main() {
  const queueDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mysteria-it-'));
  const config = loadConfig({
    SUPABASE_URL,
    SUPABASE_SERVICE_KEY: 'integration-only',
    SUPABASE_JWT_SECRET: SECRET,
    CORS_ORIGIN: 'http://localhost:3113',
    MATCH_QUEUE_DIR: queueDir,
    MIN_CLIENT_VERSION: process.env.IT_MIN_CLIENT_VERSION || '',
    PORT: String(PORT),
  });
  const quiet = { info() {}, warn() {}, error: (...a) => process.stderr.write(`${a.join(' ')}\n`), log() {} };
  const server = createGameServer({ config, supabase: absentDatabase(), GameManagerClass: InMemoryGameManager, log: quiet });
  const realLog = console.log;
  console.log = () => {};
  console.warn = () => {};
  await server.start(PORT);
  realLog(`IT-SERVER READY http://localhost:${PORT} pid ${process.pid}`);
  const stop = async () => {
    await server.stop({ drainMs: 0 }).catch(() => undefined);
    fs.rmSync(queueDir, { recursive: true, force: true });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
