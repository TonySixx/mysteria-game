'use strict';
// Records golden wire logs for the client's net layer (WP-NET) from the REAL game server code,
// in-process: GameManager with fake sockets and an in-memory database (no network, no Supabase,
// no .env). Every message the server emits to a player's socket is captured as JSON at emit time,
// exactly as socket.io would serialise it.
//
//   node record-golden.cjs <mysteria-server dir> <output dir>
//
// Output: one JSON file per game: { meta, viewers: [ { viewer, messages: [...] } ] } where a
// message is { event, data } plus optional markers the client test understands:
//   { mark: 'reload' }            — a page reload: the next reconnectedToGame starts a fresh client
//   { mark: 'drop', lastSeq }     — the socket dropped; the next reconnectedToGame answers lastSeq
//   { mark: 'lost' }              — the client never got the next gameState (gap)
//   { mark: 'resync', lastSeq }   — the client asked for resync { lastEventSeq: lastSeq }; the
//                                   next gameState is the answer
//   { mark: 'intent', name, payload } — what the player sent (for reading the log)
process.env.SUPABASE_URL = 'http://localhost:1';
process.env.SUPABASE_SERVICE_KEY = 'test';

const path = require('node:path');
const fs = require('node:fs');
const { EventEmitter } = require('node:events');

const SRV = path.resolve(process.argv[2] || '.');
const OUT = path.resolve(process.argv[3] || './golden');
const req = (p) => require(path.join(SRV, p));

const GameManager = req('GameManager');
const snapshot = req('game/ai/cardSnapshot.json');
const { snapshotCatalog } = req('game/ai/catalog');
const { DIFFICULTIES } = req('game/ai/difficulties');
const { TUNED_DECKS } = req('game/ai/decks');
const { HEROES } = req('game/ai/heroes');
const { HUMAN } = req('game/ai/seats');
const { toMove, createRandom } = req('game/ai/simulator');
const { planTurnSync } = req('game/ai/planner');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = { log: console.log, error: console.error, warn: console.warn };

function deckRows(cards) {
  return Object.entries(cards).map(([name, quantity]) => ({ quantity, cards: snapshotCatalog.byName.get(name) }));
}

// In-memory database (same shape as the server's protocol tests).
function createDatabase(decksByUser) {
  const gold = new Map();
  const stats = new Map();
  const challenge = { id: 7, name: 'Play a game', condition_type: 'games_played', condition_value: 5, reward_gold: 100 };
  const run = (table, operation, filters, values) => {
    const userId = filters.player_id || filters.id || filters.user_id;
    switch (table) {
      case 'cards':
        return snapshot;
      case 'decks':
        return { id: 1, deck_cards: decksByUser[userId] || deckRows(TUNED_DECKS.warrior.cards) };
      case 'profiles': {
        if (operation === 'update') {
          stats.set(userId, { ...stats.get(userId), ...values });
          return null;
        }
        const current = stats.get(userId) || { total_games: 0, wins: 0, losses: 0, rank: 100 };
        return { hero_id: 5, heroes: HEROES.warrior, username: userId, ...current };
      }
      case 'player_currency':
        if (operation === 'update') {
          gold.set(userId, values.gold_amount);
          return null;
        }
        return { gold_amount: gold.get(userId) ?? 100 };
      case 'player_challenges':
        if (operation === 'update') return null;
        return [{ progress: 0, challenge }];
      default:
        return null;
    }
  };
  const from = (table) => {
    const filters = {};
    let operation = 'select';
    let values = null;
    const query = {
      select: () => query,
      eq: (column, value) => {
        filters[column] = value;
        return query;
      },
      single: () => query,
      maybeSingle: () => query,
      update: (data) => {
        operation = 'update';
        values = data;
        return query;
      },
      insert: (data) => {
        operation = 'insert';
        values = data;
        return query;
      },
      then: (resolve, reject) =>
        Promise.resolve()
          .then(() => ({ data: run(table, operation, filters, values), error: null }))
          .then(resolve, reject),
    };
    return query;
  };
  return { from };
}

// A player's socket; `log` is shared by the sockets of one viewer (reconnects).
function createSocket(userId, log) {
  const listeners = new EventEmitter();
  return {
    id: `socket-${userId}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    username: userId,
    join() {},
    leave() {},
    rooms: new Set(),
    on: (event, listener) => listeners.on(event, listener),
    off: (event, listener) => listeners.off(event, listener),
    removeListener: (event, listener) => listeners.off(event, listener),
    listenerCount: (event) => listeners.listenerCount(event),
    emit: (event, data) => {
      log.push({ event, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) });
    },
    client: (event, data) => listeners.emit(event, data),
  };
}

function lastSeqOf(log) {
  let seq = 0;
  for (const m of log) {
    const state = m.event === 'gameState' ? m.data : m.event === 'reconnectedToGame' ? m.data.gameState : null;
    if (state && Number.isInteger(state.eventSeq)) seq = Math.max(seq, state.eventSeq);
  }
  return seq;
}

function createManager() {
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  const manager = new GameManager({ emit() {}, to: () => ({ emit() {} }), sockets: { sockets: new Map() } });
  manager.aiPace = 0;
  return manager;
}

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

function wireOf(move) {
  if (move.type === 'playCard') {
    return ['playCard', { cardIndex: move.cardIndex, ...(move.destinationIndex !== undefined ? { destinationIndex: move.destinationIndex } : {}) }];
  }
  if (move.type === 'attack') return ['attack', { attackerIndex: move.attackerIndex, targetIndex: move.targetIndex, isHeroTarget: move.isHeroTarget }];
  return ['useHeroAbility', undefined];
}

/**
 * Plays one game. `seats`: per player index { userId, profile } (null = the server's AI).
 * `script(ctx)` hooks add reloads, drops, gaps and rejections at given turns.
 */
async function play({ name, kind, difficulty, seats, decks, seed, script = {}, maxTurns = 70, surrenderAtTurn = null, noHeroPower = false }) {
  const manager = createManager();
  const rng = createRandom(seed);
  manager.supabase = createDatabase(decks || {});
  const viewers = seats.map((seat, index) => (seat ? { viewer: index, userId: seat.userId, log: [] } : null));
  const sockets = seats.map((seat, index) => (seat ? createSocket(seat.userId, viewers[index].log) : null));
  const gameId = kind === 'ai' ? await manager.createAIGame(sockets[HUMAN], difficulty) : await manager.createGame(sockets[0], sockets[1]);
  const game = () => manager.games.get(gameId);
  const send = (index, event, payload) => {
    viewers[index].log.push({ mark: 'intent', name: event, payload: payload ?? null });
    sockets[index].client(event, payload);
  };
  const settle = async () => {
    for (let i = 0; i < 5000; i++) {
      const g = game();
      if (!g || g.gameOver) return;
      if (seats[g.currentPlayer]) return; // a recorded seat is to move
      await sleep(5);
    }
    throw new Error(`${name}: the AI never finished its turn`);
  };
  await sleep(10);
  await settle();
  let turns = 0;
  const done = new Set();
  const once = (key) => (done.has(key) ? false : (done.add(key), true));
  while (game() && !game().gameOver && turns < maxTurns) {
    const g = game();
    const index = g.currentPlayer;
    // Hooks are keyed by the recorded turn (1 = the first turn a recorded seat plays).
    const turn = turns + 1;
    const hooks = script[turn] && once(`${turn}`) ? script[turn] : [];
    for (const hook of hooks) {
      // A gap needs the viewer to be the one moving; reloads and drops work at any time.
      if (hook.type === 'gap' && hook.viewer !== undefined && hook.viewer !== index) continue;
      await runHook(hook, index);
    }
    if (surrenderAtTurn !== null && g.turnNumber >= surrenderAtTurn) {
      send(index, 'surrender', undefined);
      await sleep(20);
      break;
    }
    for (let actions = 0; actions < 30; actions++) {
      const current = game();
      if (!current || current.gameOver || current.currentPlayer !== index) break;
      const move = planMove(current, index, seats[index].profile, rng);
      if (!move) break;
      if (noHeroPower && move.type === 'heroAbility') break;
      const [event, payload] = wireOf(move);
      send(index, event, payload);
      await sleep(2);
    }
    if (game() && !game().gameOver && game().currentPlayer === index) {
      send(index, 'endTurn', undefined);
      await sleep(2);
    }
    await settle();
    turns += 1;
  }
  // rewards / late messages
  await sleep(300);
  const final = game();
  const meta = {
    name,
    kind,
    difficulty: difficulty ?? null,
    seed,
    turns,
    winner: final ? final.winner : null,
    draw: final ? Boolean(final.draw) : null,
    reason: final ? final.endReason ?? null : null,
  };
  try {
    manager.removeGame(gameId);
  } catch {
    // ignore
  }
  return { meta, viewers: viewers.filter(Boolean).map(({ viewer, log }) => ({ viewer, messages: log })) };

  async function runHook(hook, index) {
    const v = viewers[hook.viewer ?? index];
    if (!v) return;
    const seat = hook.viewer ?? index;
    if (hook.type === 'reload' || hook.type === 'drop') {
      const lastSeq = hook.type === 'reload' ? 0 : lastSeqOf(v.log);
      v.log.push(hook.type === 'reload' ? { mark: 'reload' } : { mark: 'drop', lastSeq });
      sockets[seat].client('disconnect');
      await sleep(2);
      const fresh = createSocket(v.userId, v.log);
      sockets[seat] = fresh;
      const ok = await manager.handleReconnect(fresh, v.userId, hook.type === 'reload' ? undefined : lastSeq);
      if (!ok) throw new Error(`${name}: reconnect failed`);
      await sleep(2);
    } else if (hook.type === 'gap') {
      // The client misses the next gameState: perform one move, mark its state lost, then a
      // second move whose state shows the gap, then the client's resync.
      const before = lastSeqOf(v.log);
      const current = game();
      const move = planMove(current, index, seats[index].profile, rng);
      if (!move) return;
      v.log.push({ mark: 'lost' });
      const [event, payload] = wireOf(move);
      send(index, event, payload);
      await sleep(2);
      const next = planMove(game(), index, seats[index].profile, rng);
      if (next) {
        const [e2, p2] = wireOf(next);
        send(index, e2, p2);
        await sleep(2);
      }
      await sleep(300); // past the reply throttle
      v.log.push({ mark: 'resync', lastSeq: before });
      sockets[seat].client('resync', { lastEventSeq: before });
      await sleep(300);
    } else if (hook.type === 'reject') {
      const current = game();
      const player = current.players[index];
      const expensive = player.hand.findIndex((c) => c.manaCost > player.mana);
      if (expensive >= 0) {
        send(index, 'playCard', { cardIndex: expensive, destinationIndex: player.field.length });
        await sleep(300);
      }
      const sleepy = player.field.findIndex((u) => !u.canAttack);
      if (sleepy >= 0) {
        send(index, 'attack', { attackerIndex: sleepy, targetIndex: 0, isHeroTarget: true });
        await sleep(300);
      }
    }
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const human = (profile) => ({ userId: 'human', profile });
  const fast = DIFFICULTIES.easy.profile;
  const games = [
    {
      name: 'ai-easy',
      kind: 'ai',
      difficulty: 'easy',
      seed: 11,
      seats: [human(DIFFICULTIES.medium.profile), null],
      script: { 2: [{ type: 'reject' }], 3: [{ type: 'drop' }], 4: [{ type: 'reload' }], 5: [{ type: 'gap' }] },
    },
    {
      name: 'ai-medium',
      kind: 'ai',
      difficulty: 'medium',
      seed: 23,
      seats: [human(DIFFICULTIES.medium.profile), null],
      script: { 2: [{ type: 'reject' }], 3: [{ type: 'gap' }] },
      surrenderAtTurn: 9,
    },
    {
      name: 'ai-hard',
      kind: 'ai',
      difficulty: 'hard',
      seed: 37,
      seats: [human(DIFFICULTIES.medium.profile), null],
      script: { 3: [{ type: 'drop' }], 4: [{ type: 'reject' }] },
    },
    {
      name: 'pvp',
      kind: 'pvp',
      seed: 41,
      seats: [
        { userId: 'alice', profile: fast },
        { userId: 'bob', profile: fast },
      ],
      // odd recorded turns: alice (seat 0) moves, even: bob
      script: { 3: [{ type: 'reload', viewer: 1 }], 4: [{ type: 'reject' }], 5: [{ type: 'drop', viewer: 0 }], 8: [{ type: 'gap', viewer: 1 }] },
    },
    {
      // Both decks are Arcane Storm only ("Deal 8 damage to all characters"): the fourth storm
      // kills both heroes at once — a real draw from the real engine.
      name: 'pvp-draw',
      kind: 'pvp',
      seed: 53,
      seats: [
        { userId: 'alice', profile: { only: 'Arcane Storm' } },
        { userId: 'bob', profile: { only: 'Arcane Storm' } },
      ],
      decks: { alice: deckRows({ 'Arcane Storm': 30 }), bob: deckRows({ 'Arcane Storm': 30 }) },
      noHeroPower: true,
    },
  ];
  const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
  for (const spec of games) {
    if (only && !only.has(spec.name)) continue;
    const started = Date.now();
    const result = await play(spec);
    const file = path.join(OUT, `golden-${spec.name}.json`);
    fs.writeFileSync(file, JSON.stringify(result));
    const counts = result.viewers.map((v) => v.messages.length).join('+');
    quiet.log(`${spec.name}: ${JSON.stringify(result.meta)} messages ${counts}, ${(fs.statSync(file).size / 1024).toFixed(0)} KB, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
  process.exit(0);
}

main().catch((err) => {
  quiet.error(err);
  process.exit(1);
});
