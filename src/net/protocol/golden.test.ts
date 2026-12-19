// @vitest-environment node
/**
 * Golden wire logs from the real game server, protocol v2 (GameManager driven in-process with
 * fake sockets and in-memory providers; recorder and server commit: `__fixtures__/record-golden.cjs`
 * and each file's `meta.server`). Every
 * recorded message goes through the real session, SocketGameConnection and MatchController:
 * zero desyncs, every batch replays purely (reducer + compare), reloads start from a snapshot
 * (A1), dropped sockets come back with their lastEventSeq, a lost state is recovered from the
 * server's resync answer (B2), and the draw is a draw (A4).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '../../data/types';
import { diffSnapshots } from '../../domain/compare';
import { applyEvents } from '../../domain/reducer';
import type { GameSnapshot } from '../../domain/snapshot';
import { MatchController } from '../../match/MatchController';
import type { MatchMessage } from '../GameConnection';
import { createGameSession, type SessionAuth } from '../session/createGameSession';
import type { GameSession, GameStart } from '../session/types';
import { FakeClock, FakeSocket } from '../testing/fakes';
import type { SocketGameConnection } from './SocketGameConnection';

type Recorded =
  | { event: string; data: unknown }
  | { mark: 'reload' }
  | { mark: 'drop'; lastSeq: number }
  | { mark: 'lost' }
  | { mark: 'resync'; lastSeq: number }
  | { mark: 'gone' }
  | { mark: 'intent'; name: string; payload: unknown };

interface GoldenLog {
  meta: { name: string; kind: 'ai' | 'pvp'; difficulty: string | null; winner: number | null; reason: string | null };
  viewers: Array<{ viewer: number; messages: Recorded[] }>;
}

export const GOLDEN_LOGS = ['ai-easy', 'ai-medium', 'ai-hard', 'pvp', 'pvp-draw', 'pvp-disconnect'] as const;

const load = (name: string): GoldenLog => JSON.parse(readFileSync(new URL(`./__fixtures__/golden-${name}.json`, import.meta.url), 'utf8')) as GoldenLog;

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const auth = (userId: string): SessionAuth => ({
  getSession: () => Promise.resolve({ userId, accessToken: `token-${userId}`, username: userId } as Session),
  onSessionChange: () => () => undefined,
});

type Board = Extract<MatchMessage, { snapshot: GameSnapshot }>;

/** One client of one viewer: session + socket + the match screen (controller) of the current game. */
class Client {
  readonly clock = new FakeClock();
  readonly sockets: FakeSocket[] = [];
  session!: GameSession;
  start: GameStart | null = null;
  controller: MatchController | null = null;
  /** Match messages of the current screen, in order. */
  readonly messages: MatchMessage[] = [];
  readonly pureDiffs: string[] = [];
  private authoritative: GameSnapshot | null = null;

  constructor(readonly userId: string) {}

  async open(): Promise<void> {
    this.session = createGameSession(auth(this.userId), {
      serverUrl: 'http://golden',
      timers: this.clock,
      environment: null,
      getUsername: () => Promise.resolve(this.userId),
      socketFactory: (_url, options) => {
        const socket = new FakeSocket(options);
        this.sockets.push(socket);
        return socket;
      },
    });
    this.session.onGameStart((connection, snapshot, info) => this.attach({ connection, snapshot, info }));
    await flush();
  }

  get socket(): FakeSocket {
    return this.sockets[this.sockets.length - 1];
  }

  get connection(): SocketGameConnection {
    return this.start!.connection as SocketGameConnection;
  }

  private attach(start: GameStart): void {
    this.start = start;
    start.connection.subscribe((message) => {
      this.messages.push(message);
      this.checkPure(message);
    });
    this.controller = new MatchController({ connection: start.connection, now: () => this.clock.now() });
  }

  private checkPure(message: MatchMessage): void {
    if (message.type === 'snapshot') {
      this.authoritative = message.snapshot;
    } else if (message.type === 'batch') {
      if (this.authoritative) {
        const diffs = diffSnapshots(applyEvents(this.authoritative, message.events), message.snapshot);
        for (const d of diffs) this.pureDiffs.push(`seq ${message.snapshot.seq}: ${d}`);
      }
      this.authoritative = message.snapshot;
    }
  }

  drain(): void {
    for (let i = 0; i < 5000 && this.controller?.director.status.busy; i++) this.controller.tick(0.25);
  }

  get desyncs(): number {
    return this.controller?.store.getState().desyncs ?? 0;
  }

  get boards(): Board[] {
    return this.messages.filter((m): m is Board => m.type === 'batch' || m.type === 'snapshot');
  }

  dispose(): void {
    this.controller?.dispose();
    this.session.close();
  }
}

async function replay(log: GoldenLog, viewerIndex: number) {
  const { meta } = log;
  const viewer = log.viewers.find((v) => v.viewer === viewerIndex)!;
  const userId = meta.kind === 'ai' ? 'human' : viewerIndex === 0 ? 'alice' : 'bob';
  const clients: Client[] = [];
  let client = new Client(userId);
  clients.push(client);
  await client.open();
  const facts = { reloads: 0, drops: 0, gaps: 0 };

  // The game request the recorded server answered (its joinGameResponse is in the log).
  const request = meta.kind === 'ai' ? client.session.startAIGame((meta.difficulty ?? 'medium') as 'easy') : client.session.findGame();

  let skipNextState = false;
  for (const entry of viewer.messages) {
    if ('mark' in entry) {
      if (entry.mark === 'drop') {
        facts.drops += 1;
        client.drain();
        client.socket.drop();
        client.socket.acceptConnect();
        // The session asks for its game with what it holds (§6.1).
        expect(client.socket.sentOf('attemptReconnect').at(-1)).toEqual({ lastEventSeq: entry.lastSeq });
      } else if (entry.mark === 'reload') {
        facts.reloads += 1;
        client.drain();
        client.dispose();
        client = new Client(userId);
        clients.push(client);
        await client.open();
        // A fresh page asks whether the server holds a game for it.
        expect(client.socket.sentOf('attemptReconnect').at(-1)).toEqual({});
      } else if (entry.mark === 'gone') {
        client.drain();
        client.socket.drop();
        break; // this player never comes back
      } else if (entry.mark === 'lost') {
        skipNextState = true;
      } else if (entry.mark === 'resync') {
        facts.gaps += 1;
        // The connection noticed the gap and asked for exactly the missing events (B2).
        expect(client.socket.sentOf('resync').at(-1)).toEqual({ lastEventSeq: entry.lastSeq });
      }
      continue;
    }
    if (entry.event === 'gameState' && skipNextState) {
      skipNextState = false;
      continue;
    }
    client.socket.serverEmit(entry.event, entry.data);
    client.drain();
  }
  client.drain();
  expect((await request).ok).toBe(true);
  return { client, clients, facts };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
});

function expectClean(result: Awaited<ReturnType<typeof replay>>): GameSnapshot {
  const { client, clients } = result;
  for (const c of clients) {
    expect(c.pureDiffs).toEqual([]);
    expect(c.desyncs).toBe(0);
  }
  const stats = client.connection.stats;
  expect(stats.malformed).toBe(0);
  expect(stats.unreadableEvents).toBe(0);
  expect(stats.gapFallbacks).toBe(0);
  for (const board of client.boards) {
    if (board.type === 'batch') for (const e of board.events) expect(e.type).not.toBe('unknown');
  }
  // The board the screen ends on is the server's last state.
  const last = client.boards.at(-1)!.snapshot;
  expect(diffSnapshots(client.controller!.director.authoritative, last)).toEqual([]);
  return last;
}

const sideOf = (winner: number | null, viewer: number) => (winner === null ? null : winner === viewer ? 'self' : 'opponent');

describe('golden logs (real server code, in-process)', () => {
  it('AI easy: rejection, drop + reconnect, page reload (A1) and a lost state (B2)', async () => {
    const log = load('ai-easy');
    const result = await replay(log, 0);
    const final = expectClean(result);
    expect(result.facts).toMatchObject({ drops: 1, reloads: 1, gaps: 1 });
    // After the reload the new screen starts from a snapshot, never a batch, without an intro (A1).
    const first = result.client.boards[0];
    expect(first).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
    expect((first as Extract<MatchMessage, { type: 'snapshot' }>).intro).toBeUndefined();
    expect(result.client.connection.stats.gapsRecovered).toBe(1);
    expect(final.result).toMatchObject({ winner: sideOf(log.meta.winner, 0), reason: 'heroDefeated' });
    expect(result.client.messages.some((m) => m.type === 'rewards')).toBe(true);
    // The first screen started with the join snapshot and its intro.
    expect(result.clients[0].boards[0]).toMatchObject({ type: 'snapshot', reason: 'join' });
    expect((result.clients[0].boards[0] as Extract<MatchMessage, { type: 'snapshot' }>).intro?.map((e) => e.type)).toEqual(['gameStarted', 'turnStarted']);
  });

  it('AI medium: rejection, lost state, surrender', async () => {
    const result = await replay(load('ai-medium'), 0);
    const final = expectClean(result);
    expect(result.client.connection.stats.gapsRecovered).toBe(1);
    expect(final.result).toMatchObject({ winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' });
  });

  it('AI hard: drop + reconnect with lastEventSeq', async () => {
    const log = load('ai-hard');
    const result = await replay(log, 0);
    const final = expectClean(result);
    expect(result.facts.drops).toBe(1);
    expect(final.result?.winner).toBe(sideOf(log.meta.winner, 0));
  });

  it('PvP, both viewers: reload, drop, opponent connection, lost state', async () => {
    const log = load('pvp');
    for (const viewer of [0, 1]) {
      const result = await replay(log, viewer);
      const final = expectClean(result);
      expect(final.result?.winner).toBe(sideOf(log.meta.winner, viewer));
      expect(result.clients.flatMap((c) => c.messages).some((m) => m.type === 'opponentConnection')).toBe(true);
      if (viewer === 1) expect(result.facts).toMatchObject({ reloads: 1, gaps: 1 });
      else expect(result.facts.drops).toBe(1);
      // Emotes and chat both ways, with the server's wire names (well_played → wellPlayed).
      const all = result.clients.flatMap((c) => c.messages);
      expect(all.filter((m) => m.type === 'emote').length).toBeGreaterThan(0);
      for (const m of all) if (m.type === 'emote') expect(m.emote).toBe('wellPlayed');
      expect(all.some((m) => m.type === 'chat')).toBe(true);
    }
  });

  it('a player who never comes back loses by disconnect', async () => {
    const log = load('pvp-disconnect');
    const stayed = await replay(log, 0);
    const final = expectClean(stayed);
    expect(final.result).toMatchObject({ winner: 'self', reason: 'disconnect' });
    expect(stayed.client.messages).toContainEqual(expect.objectContaining({ type: 'opponentConnection', status: 'disconnected' }));
    expect(stayed.client.messages.some((m) => m.type === 'rewards')).toBe(true);
    const left = await replay(log, 1);
    expectClean(left);
    expect(left.client.messages.at(-1)).toEqual({ type: 'connection', status: 'reconnecting' });
  });

  it('a real draw is a draw for both viewers (A4)', async () => {
    const log = load('pvp-draw');
    for (const viewer of [0, 1]) {
      const result = await replay(log, viewer);
      const final = expectClean(result);
      expect(final.result).toMatchObject({ winner: 'draw', reason: 'draw' });
      expect(final.players.self.hero.health).toBeLessThanOrEqual(0);
      expect(final.players.opponent.hero.health).toBeLessThanOrEqual(0);
    }
  });
});
