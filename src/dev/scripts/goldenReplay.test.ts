// @vitest-environment node
/**
 * Golden-log replay for the PRESENTATION: every recorded server log in
 * `src/net/protocol/__fixtures__/golden-*.json` (WP-NET vendors the server's scenarios there) goes
 * through the real session, SocketGameConnection and MatchController, for every viewer. Checked:
 * no desync (except the one a `prepared` scenario's recorder causes by changing the state without
 * events), every event type the logs push is presented in a beat, nothing is left unsettled (not
 * busy, every held wind-up resumed or cancelled), the board ends on the server's last state, and
 * every `fx.effect` names one outcome per target. (WP-NET's golden.test checks the wire side.)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '../../data/types';
import { diffSnapshots } from '../../domain/compare';
import type { GameEvent } from '../../domain/events';
import type { GameSnapshot } from '../../domain/snapshot';
import { MatchController } from '../../match/MatchController';
import type { MatchMessage } from '../../net/GameConnection';
import { createGameSession, type SessionAuth } from '../../net/session/createGameSession';
import type { GameSession, GameStart } from '../../net/session/types';
import { FakeClock, FakeSocket } from '../../net/testing/fakes';
import type { SocketGameConnection } from '../../net/protocol/SocketGameConnection';

type Recorded =
  | { event: string; data: unknown }
  | { mark: 'reload' }
  | { mark: 'drop'; lastSeq: number }
  | { mark: 'lost' }
  | { mark: 'resync'; lastSeq: number }
  | { mark: 'gone' }
  | { mark: 'intent'; name: string; payload: unknown };

interface GoldenLog {
  meta: { name: string; kind: 'ai' | 'pvp'; difficulty: string | null; winner: number | null; reason: string | null; prepared?: boolean };
  viewers: Array<{ viewer: number; userId?: string; protocolVersion?: number; messages: Recorded[] }>;
}

const DIR = new URL('../../net/protocol/__fixtures__/', import.meta.url);
const FILES = readdirSync(DIR).filter((f) => /^golden-.*\.json$/.test(f)).sort();
const load = (file: string): GoldenLog => JSON.parse(readFileSync(new URL(file, DIR), 'utf8')) as GoldenLog;
// Which viewers each log has, without parsing ~11 MB of logs at collection: WP-NET's index says
// (AI games one viewer, PvP two); a log it does not list is read.
const INDEX = JSON.parse(readFileSync(new URL('golden.index.json', DIR), 'utf8')) as { scenarios: Array<{ file: string; kind: 'ai' | 'pvp' }> };
const viewersOf = (file: string): number[] => {
  const listed = INDEX.scenarios.find((s) => s.file === file);
  return listed ? (listed.kind === 'ai' ? [0] : [0, 1]) : load(file).viewers.map((v) => v.viewer);
};
const CASES = FILES.flatMap((file) => viewersOf(file).map((viewer) => [file, viewer] as const));

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const auth = (userId: string): SessionAuth => ({
  getSession: () => Promise.resolve({ userId, accessToken: `token-${userId}`, username: userId } as Session),
  onSessionChange: () => () => undefined,
});

const presentedTypes = new Set<string>();
const pushedTypes = new Set<string>();
const problems: string[] = [];

class Client {
  readonly clock = new FakeClock();
  readonly sockets: FakeSocket[] = [];
  session!: GameSession;
  start: GameStart | null = null;
  controller: MatchController | null = null;
  readonly messages: MatchMessage[] = [];
  windups = 0;
  /** Desyncs caused by the recorder's prepared state (changed without events, served as a resync answer). */
  prepared = 0;
  settles = 0;
  constructor(readonly userId: string, readonly label: string) {}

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
      if (message.type === 'batch') for (const e of message.events) pushedTypes.add(e.type);
    });
    this.controller = new MatchController({
      connection: start.connection,
      now: () => this.clock.now(),
      fallbackTicker: false,
      onBeatStart: (b) => {
        for (const e of b.events as GameEvent[]) presentedTypes.add(e.type);
      },
    });
    this.controller.cues.onAny((name, params) => {
      const p = params as { targets?: unknown[]; outcomes?: unknown[]; effectId?: string };
      if (name === 'fx.effect' && p.targets && p.targets.length > 0 && p.outcomes?.length !== p.targets.length) problems.push(`${this.label}: misaligned ${p.effectId}`);
      if (name === 'unit.attackWindup') this.windups += 1;
      if (name === 'unit.attack' && (params as { resume?: boolean }).resume) this.settles += 1;
      if (name === 'board.resync') this.settles = this.windups;
      if (name === 'unit.attackCancel') this.settles += 1;
    });
  }
  drain(): void {
    for (let i = 0; i < 5000 && this.controller?.director.status.busy; i++) this.controller.tick(0.25);
  }
  get desyncs(): number {
    return this.controller?.store.getState().desyncs ?? 0;
  }
  dispose(): void {
    this.controller?.dispose();
    this.session.close();
  }
}

async function replay(log: GoldenLog, viewerIndex: number) {
  const { meta } = log;
  const viewer = log.viewers.find((v) => v.viewer === viewerIndex)!;
  const userId = viewer.userId ?? (meta.kind === 'ai' ? 'human' : viewerIndex === 0 ? 'alice' : 'bob');
  const label = `${meta.name}#${viewerIndex}`;
  const clients: Client[] = [];
  let client = new Client(userId, label);
  clients.push(client);
  await client.open();
  const request = meta.kind === 'ai' ? client.session.startAIGame((meta.difficulty ?? 'medium') as 'easy') : client.session.findGame();
  let skipNextState = false;
  let preparing = false;
  for (const entry of viewer.messages) {
    if ('mark' in entry) {
      if (entry.mark === 'drop') {
        client.drain();
        client.socket.drop();
        client.socket.acceptConnect();
      } else if (entry.mark === 'reload') {
        client.drain();
        client.dispose();
        client = new Client(userId, label);
        clients.push(client);
        await client.open();
      } else if (entry.mark === 'gone') {
        client.drain();
        client.socket.drop();
        break;
      } else if (entry.mark === 'lost') {
        skipNextState = true;
      } else if (entry.mark === 'resync' && meta.prepared && (entry as { lastSeq?: unknown }).lastSeq == null) {
        preparing = true;
      }
      continue;
    }
    if (preparing && entry.event === 'gameState') {
      const before = client.desyncs;
      client.socket.serverEmit(entry.event, entry.data);
      client.drain();
      client.prepared += client.desyncs - before;
      preparing = false;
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
  await request;
  return { client, clients, label };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => warn.mockRestore());

// Load-proof (a loaded machine runs many gates at once): one test per log and viewer, each loads
// its own log, and a generous timeout for this file only (each takes ~0.1–0.3 s idle).
describe('golden logs through the match layer (presentation)', { timeout: 120_000 }, () => {
  it('has logs to replay', () => {
    expect(FILES.length).toBeGreaterThan(0);
  });

  it.each(CASES)('%s, viewer %i', async (file, viewer) => {
    const { client, clients, label } = await replay(load(file), viewer);
    const found: string[] = [];
    for (const c of clients) {
      if (c.desyncs - c.prepared) found.push(`${label}: ${c.desyncs - c.prepared} desyncs`);
      if (c.controller?.director.status.busy) found.push(`${label}: still busy`);
    }
    if (client.windups > client.settles) found.push(`${label}: ${client.windups - client.settles} wind-ups never settled`);
    const boards = client.messages.filter((m): m is Extract<MatchMessage, { snapshot: GameSnapshot }> => m.type === 'batch' || m.type === 'snapshot');
    const last = boards.at(-1)?.snapshot;
    if (last && client.controller) {
      const d = diffSnapshots(client.controller.director.presented, last);
      if (d.length) found.push(`${label}: final board differs ${d.slice(0, 3).join('; ')}`);
    }
    client.dispose();
    problems.push(...found);
    expect(found).toEqual([]);
  });
  it('nothing desynced or was left unsettled, and every pushed event type was presented', () => {
    expect(problems).toEqual([]);
    expect([...pushedTypes].filter((t) => !presentedTypes.has(t))).toEqual([]);
  });
});
