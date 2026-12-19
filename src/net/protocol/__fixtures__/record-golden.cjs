'use strict';
// Records the golden wire logs of the client's net layer (WP-NET) from the REAL game server code,
// in-process: GameManager with fake sockets (protocol v2, as the 2.0 client's handshake sets it)
// and in-memory providers (loadout, match recorder, profiles, catalog). No network, no Supabase,
// no .env. Every message the server emits to a player's socket is captured as JSON at emit time,
// exactly as socket.io would serialise it. Player moves are chosen by the server's own AI planner.
//
//   node src/net/protocol/__fixtures__/record-golden.cjs <mysteria-server checkout> [out dir]
//   ONLY=ai-easy,pvp node …          record only these games
//   SWEEP=40 node …                   coverage sweep: play 40 seeded games, print event coverage
//
// Recorded with the server at the commit named in each file's `meta.server` (git describe of the
// checkout). Output: golden-<name>.json = { meta, viewers: [ { viewer, messages } ] }; a message
// is { event, data } or a marker the replay test understands:
//   { mark: 'reload' }            a page reload: a fresh client; the next reconnectedToGame is its game
//   { mark: 'drop', lastSeq }     the socket dropped and came back; the client asks with lastSeq
//   { mark: 'lost' }              the client never got the next gameState (a gap)
//   { mark: 'resync', lastSeq }   the client asked resync { lastEventSeq }; the next gameState answers
//   { mark: 'gone' }              the socket dropped for good (disconnect loss)
//   { mark: 'intent', name, payload }  what the player sent (for reading the log)
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');

const SRV = path.resolve(process.argv[2] || '.');
const OUT = path.resolve(process.argv[3] || path.join(__dirname));
const req = (p) => require(path.join(SRV, p));

const GameManager = req('GameManager');
const snapshot = req('game/ai/cardSnapshot.json');
const { snapshotCatalog } = req('game/ai/catalog');
const { DIFFICULTIES } = req('game/ai/difficulties');
const { TUNED_DECKS } = req('game/ai/decks');
const { HEROES } = req('game/ai/heroes');
const { toMove, createRandom } = req('game/ai/simulator');
const { planTurnSync } = req('game/ai/planner');

const out = { log: console.log, error: console.error };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const serverCommit = (() => {
  try {
    return execFileSync('git', ['-C', SRV, 'describe', '--always', '--dirty'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
})();

// ── providers (in memory) ───────────────────────────────────────────────────

function deckRows(cards) {
  return Object.entries(cards).map(([name, quantity]) => ({ ...snapshotCatalog.byName.get(name), quantity }));
}

function createBackend(decks, heroes, cardBacks) {
  const sideOf = (result, key) => ({
    playerId: result[key],
    result: result.outcome === 'draw' ? 'draw' : result.outcome === key ? 'win' : 'loss',
    gold: result.outcome === key ? 50 : 0,
    goldBalance: 1000,
    countsForRewards: true,
    rewardBlockedReason: null,
    ...(result.mode === 'pvp' ? { rankBefore: 1000, rankAfter: result.outcome === key ? 1025 : 975, rankDelta: result.outcome === key ? 25 : -25 } : {}),
    completedChallenges: [],
    challengeProgress: [{ challengeId: 3, challengeName: 'Play 10 games', currentProgress: 1, targetProgress: 10 }],
    unlockedCardBacks: [],
  });
  return {
    loadoutProvider: {
      async get(userId) {
        return {
          ok: true,
          error: null,
          userId,
          username: userId,
          rank: 1000,
          hero: heroes[userId] || HEROES.warrior,
          cardBack: { id: 1, slug: cardBacks[userId] || 'sanctum-seal', name: 'Back', rarity: 'common' },
          deck: { id: 1, name: 'Deck', source: 'active', problem: null, total: 30, cards: deckRows(decks[userId] || TUNED_DECKS.warrior.cards) },
        };
      },
    },
    matchRecorder: {
      async record(result) {
        return {
          gameId: result.gameId,
          mode: result.mode,
          outcome: result.outcome,
          duplicate: false,
          player1: sideOf(result, 'player1'),
          player2: result.player2 ? sideOf(result, 'player2') : null,
        };
      },
    },
    profileProvider: { async get(userId) { return { userId, username: userId, rank: 1000 }; } },
    catalogProvider: { async getCards() { return snapshot; } },
  };
}

// ── sockets ─────────────────────────────────────────────────────────────────

/** A v2 client socket; `log` is shared by the sockets of one viewer (reconnects). */
function createSocket(userId, log) {
  const listeners = new EventEmitter();
  const socket = {
    id: `socket-${userId}-${Math.random().toString(36).slice(2, 8)}`,
    userId,
    username: userId,
    connected: true,
    protocolVersion: 2,
    handshake: { auth: { protocolVersion: 2 } },
    join() {},
    leave() {},
    on: (event, listener) => listeners.on(event, listener),
    off: (event, listener) => listeners.off(event, listener),
    removeListener: (event, listener) => listeners.off(event, listener),
    listenerCount: (event) => listeners.listenerCount(event),
    emit: (event, data) => {
      if (!socket.connected) return; // a dead socket hears nothing
      log.push({ event, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) });
    },
    client: (event, data) => listeners.emit(event, data),
    drop() {
      socket.connected = false;
      listeners.emit('disconnect', 'transport close');
    },
  };
  return socket;
}

function lastSeqOf(log) {
  let seq = 0;
  for (const m of log) {
    const state = m.event === 'gameState' ? m.data : m.event === 'reconnectedToGame' ? m.data.gameState : null;
    if (state && Number.isInteger(state.eventSeq)) seq = Math.max(seq, state.eventSeq);
  }
  return seq;
}

function createManager(options) {
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  const io = { emit() {}, to: () => ({ emit() {} }), sockets: { sockets: new Map() } };
  const manager = new GameManager(io, { ...options, protocolVersionOf: (socket) => socket.protocolVersion ?? 1 });
  manager.supabase = new Proxy({}, { get() { throw new Error('the recorder never uses a database'); } });
  manager.aiPace = 0;
  // Like meta/app.js: a new connection is announced, its end handled.
  const connect = manager.handlePlayerConnect.bind(manager);
  manager.handlePlayerConnect = (socket, ...rest) => {
    socket.on('disconnect', () => manager.handleSocketDisconnect(socket));
    return connect(socket, ...rest);
  };
  return manager;
}

// ── moves ───────────────────────────────────────────────────────────────────

function planMove(game, index, profile, rng) {
  if (profile.only) {
    // Scripted player: plays the named card whenever it can, nothing else.
    const player = game.players[index];
    const cardIndex = player.hand.findIndex((c) => c.name === profile.only && c.manaCost <= player.mana);
    return cardIndex >= 0 ? { type: 'playCard', cardIndex } : null;
  }
  const { plan } = planTurnSync(game, index, snapshotCatalog, profile, Math.floor(rng() * 4294967296));
  return plan.length > 0 ? toMove(game, plan[0]) : null;
}

function wireOf(move, requestId) {
  if (move.type === 'playCard') {
    return ['playCard', { cardIndex: move.cardIndex, ...(move.destinationIndex !== undefined ? { destinationIndex: move.destinationIndex } : {}), requestId }];
  }
  if (move.type === 'attack') return ['attack', { attackerIndex: move.attackerIndex, targetIndex: move.targetIndex, isHeroTarget: move.isHeroTarget, requestId }];
  return ['useHeroAbility', { requestId }];
}

function randomDeck(rng) {
  const pool = [...snapshotCatalog.byName.values()].filter((c) => c.rarity !== 'legendary' || rng() < 0.3).map((c) => c.name);
  const deck = {};
  let total = 0;
  while (total < 30) {
    const name = pool[Math.floor(rng() * pool.length)];
    if ((deck[name] || 0) >= 2) continue;
    deck[name] = (deck[name] || 0) + 1;
    total += 1;
  }
  return deck;
}

// ── one game ────────────────────────────────────────────────────────────────

/**
 * `seats`: per player index { userId, profile } (null = the server's AI).
 * `script[t]`: hooks at the t-th recorded turn (1 = the first turn a recorded seat plays).
 */
async function play(spec) {
  const { name, kind, difficulty, seats, seed, script = {}, maxTurns = 70, surrenderAtTurn = null, noHeroPower = false } = spec;
  const rng = createRandom(seed);
  const decks = spec.decks || {};
  const manager = createManager(createBackend(decks, spec.heroes || {}, spec.cardBacks || {}));
  if (spec.reconnectTimeoutMs) manager.RECONNECT_TIMEOUT = spec.reconnectTimeoutMs;
  const viewers = seats.map((seat, index) => (seat ? { viewer: index, userId: seat.userId, log: [] } : null));
  const sockets = seats.map((seat, index) => (seat ? createSocket(seat.userId, viewers[index].log) : null));
  const requestIds = seats.map(() => 0);
  for (const socket of sockets) if (socket) await manager.handlePlayerConnect(socket);

  if (kind === 'ai') {
    await manager.startAIGame(sockets[0], { difficulty });
  } else {
    await manager.joinQueue(sockets[0], {});
    await manager.joinQueue(sockets[1], {});
  }
  const gameId = [...manager.games.keys()][0];
  if (!gameId) throw new Error(`${name}: no game was created`);
  const game = () => manager.games.get(gameId);
  const send = (index, event, payload) => {
    viewers[index].log.push({ mark: 'intent', name: event, payload: payload ?? null });
    sockets[index].client(event, payload);
  };
  const nextId = (index) => (requestIds[index] += 1);
  const settle = async () => {
    for (let i = 0; i < 6000; i++) {
      const g = game();
      if (!g || g.gameOver) return;
      if (seats[g.currentPlayer] && sockets[g.currentPlayer].connected) return;
      await sleep(5);
    }
    throw new Error(`${name}: the AI never finished its turn`);
  };
  await sleep(10);
  await settle();
  let turns = 0;
  const done = new Set();
  while (game() && !game().gameOver && turns < maxTurns) {
    const g = game();
    const index = g.currentPlayer;
    const turn = turns + 1;
    const hooks = script[turn] && !done.has(turn) ? (done.add(turn), script[turn]) : [];
    let stop = false;
    for (const hook of hooks) {
      if (hook.type === 'gap' && hook.viewer !== undefined && hook.viewer !== index) continue;
      stop = (await runHook(hook, index)) === 'stop' || stop;
    }
    if (stop) break;
    if (surrenderAtTurn !== null && g.turnNumber >= surrenderAtTurn) {
      send(index, 'surrender', { requestId: nextId(index) });
      await sleep(20);
      break;
    }
    for (let actions = 0; actions < 30; actions++) {
      const current = game();
      if (!current || current.gameOver || current.currentPlayer !== index) break;
      const move = planMove(current, index, seats[index].profile, rng);
      if (!move) break;
      if (noHeroPower && move.type === 'heroAbility') break;
      const [event, payload] = wireOf(move, nextId(index));
      send(index, event, payload);
      await sleep(2);
    }
    if (game() && !game().gameOver && game().currentPlayer === index) {
      send(index, 'endTurn', { requestId: nextId(index) });
      await sleep(2);
    }
    await settle();
    turns += 1;
  }
  await sleep(400); // final state, rewards
  const final = game();
  const meta = {
    name,
    kind,
    difficulty: difficulty ?? null,
    seed,
    server: serverCommit,
    protocolVersion: 2,
    turns,
    winner: final ? final.winner : null,
    isDraw: final ? Boolean(final.isDraw) : null,
    reason: final ? final.endReason ?? null : null,
  };
  try {
    manager.removeGame(gameId);
  } catch {
    // ignore
  }
  return { meta, viewers: viewers.filter(Boolean).map(({ viewer, log }) => ({ viewer, messages: log })) };

  async function runHook(hook, index) {
    const seat = hook.viewer ?? index;
    const v = viewers[seat];
    if (!v) return undefined;
    if (hook.type === 'reload' || hook.type === 'drop') {
      const lastSeq = hook.type === 'reload' ? 0 : lastSeqOf(v.log);
      v.log.push(hook.type === 'reload' ? { mark: 'reload' } : { mark: 'drop', lastSeq });
      sockets[seat].drop();
      await sleep(2);
      const fresh = createSocket(v.userId, v.log);
      sockets[seat] = fresh;
      await manager.handlePlayerConnect(fresh);
      const ok = await manager.handleReconnect(fresh, v.userId, hook.type === 'reload' ? undefined : lastSeq);
      if (!ok) fresh.emit('reconnectFailed');
      await sleep(5);
    } else if (hook.type === 'gone') {
      // The player leaves for good: after the reconnect window the game is theirs to lose.
      v.log.push({ mark: 'gone' });
      sockets[seat].drop();
      await sleep((spec.reconnectTimeoutMs || 30000) + 300);
      return 'stop';
    } else if (hook.type === 'gap') {
      // One move whose state the client never gets, a second whose state shows the gap, then the
      // client's resync (past the reply throttle).
      const before = lastSeqOf(v.log);
      const move = planMove(game(), index, seats[index].profile, rng);
      if (!move) return undefined;
      v.log.push({ mark: 'lost' });
      const [event, payload] = wireOf(move, nextId(index));
      send(index, event, payload);
      await sleep(2);
      const next = planMove(game(), index, seats[index].profile, rng);
      if (next) {
        const [e2, p2] = wireOf(next, nextId(index));
        send(index, e2, p2);
        await sleep(2);
      }
      await sleep(300);
      v.log.push({ mark: 'resync', lastSeq: before });
      sockets[seat].client('resync', { lastEventSeq: before });
      await sleep(300);
    } else if (hook.type === 'reject') {
      // Requests the server refuses (sender-only answers with replies and a notification).
      const player = game().players[index];
      const expensive = player.hand.findIndex((c) => c.manaCost > player.mana);
      if (expensive >= 0) {
        send(index, 'playCard', { cardIndex: expensive, destinationIndex: player.field.length, requestId: nextId(index) });
        await sleep(300);
      }
      send(index, 'playCard', { cardIndex: 99, requestId: nextId(index) }); // INVALID_REQUEST
      await sleep(300);
      if (seats[1 - index]) {
        send(1 - index, 'endTurn', { requestId: nextId(1 - index) }); // NOT_YOUR_TURN
        await sleep(300);
      }
    } else if (hook.type === 'social') {
      send(index, 'emote', { emote: 'well_played', requestId: nextId(index) });
      await sleep(5);
      send(index, 'emote', { emote: 'dance', requestId: nextId(index) }); // EMOTE_UNKNOWN
      await sleep(300);
      send(index, 'chatMessage', { message: '  good luck <b>have fun</b>  ' });
      await sleep(5);
    }
    return undefined;
  }
}

// ── the games ───────────────────────────────────────────────────────────────

const human = (profile, userId = 'human') => ({ userId, profile });
const medium = DIFFICULTIES.medium.profile;
const fast = DIFFICULTIES.easy.profile;

const GAMES = [
  {
    name: 'ai-easy',
    kind: 'ai',
    difficulty: 'easy',
    seed: 11,
    seats: [human(medium), null],
    script: { 2: [{ type: 'reject' }], 3: [{ type: 'drop' }], 4: [{ type: 'reload' }], 5: [{ type: 'gap' }] },
  },
  {
    name: 'ai-medium',
    kind: 'ai',
    difficulty: 'medium',
    seed: 23,
    seats: [human(medium), null],
    script: { 2: [{ type: 'reject' }], 3: [{ type: 'gap' }] },
    surrenderAtTurn: 9,
  },
  {
    name: 'ai-hard',
    kind: 'ai',
    difficulty: 'hard',
    seed: 37,
    seats: [human(medium), null],
    script: { 3: [{ type: 'drop' }], 4: [{ type: 'reject' }] },
  },
  {
    name: 'pvp',
    kind: 'pvp',
    seed: 41,
    seats: [human(fast, 'alice'), human(fast, 'bob')],
    cardBacks: { alice: 'moonstone-ward' },
    // odd recorded turns: alice (seat 0) moves, even: bob
    script: { 2: [{ type: 'social' }], 3: [{ type: 'reload', viewer: 1 }], 4: [{ type: 'reject' }], 5: [{ type: 'drop', viewer: 0 }], 8: [{ type: 'gap', viewer: 1 }] },
  },
  {
    // Both decks are Arcane Storm only ("Deal 8 damage to all characters"): the fourth storm
    // kills both heroes at once — a real draw from the real engine.
    name: 'pvp-draw',
    kind: 'pvp',
    seed: 53,
    seats: [human({ only: 'Arcane Storm' }, 'alice'), human({ only: 'Arcane Storm' }, 'bob')],
    decks: { alice: { 'Arcane Storm': 30 }, bob: { 'Arcane Storm': 30 } },
    noHeroPower: true,
  },
  {
    // Bob closes the game and never comes back: he loses by disconnect.
    name: 'pvp-disconnect',
    kind: 'pvp',
    seed: 61,
    seats: [human(fast, 'alice'), human(fast, 'bob')],
    reconnectTimeoutMs: 400,
    script: { 4: [{ type: 'gone', viewer: 1 }] },
  },
];

async function sweep(count) {
  const { WIRE_EVENTS } = { WIRE_EVENTS: null };
  void WIRE_EVENTS;
  const totals = {};
  for (let seed = 100; seed < 100 + count; seed++) {
    const r = createRandom(seed * 7 + 3);
    const spec = {
      name: `sweep-${seed}`,
      kind: 'ai',
      difficulty: ['easy', 'medium', 'hard'][seed % 3],
      seed,
      seats: [human(fast), null],
      decks: { human: randomDeck(r) },
    };
    const result = await play(spec);
    const types = {};
    for (const m of result.viewers[0].messages) {
      const state = m.event === 'gameState' ? m.data : m.event === 'reconnectedToGame' ? m.data.gameState : null;
      for (const e of state?.events ?? []) types[e.type] = (types[e.type] || 0) + 1;
    }
    for (const t of Object.keys(types)) totals[t] = (totals[t] || 0) + 1;
    out.log(`${seed} ${result.meta.reason} ${JSON.stringify(Object.keys(types).sort())}`);
  }
  out.log(JSON.stringify(totals));
}

async function main() {
  if (process.env.SWEEP) {
    await sweep(Number(process.env.SWEEP));
    process.exit(0);
  }
  const extra = process.env.EXTRA ? JSON.parse(fs.readFileSync(process.env.EXTRA, 'utf8')) : [];
  const games = [...GAMES, ...extra.map((g) => ({ ...g, seats: [human(fast), null] }))];
  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  fs.mkdirSync(OUT, { recursive: true });
  for (const spec of games) {
    if (only && !only.has(spec.name)) continue;
    const started = Date.now();
    const result = await play(spec);
    const file = path.join(OUT, `golden-${spec.name}.json`);
    fs.writeFileSync(file, JSON.stringify(result));
    const counts = result.viewers.map((v) => v.messages.length).join('+');
    out.log(`${spec.name}: ${JSON.stringify(result.meta)} messages ${counts}, ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
  process.exit(0);
}

module.exports = { GAMES, randomDeck };

if (require.main === module) {
  main().catch((err) => {
    out.error(err);
    process.exit(1);
  });
}
