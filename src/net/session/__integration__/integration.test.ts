// @vitest-environment node
/**
 * Real-socket integration against the real game server code (meta/app.js + GameManager), run
 * locally by `./it-server.cjs` with in-memory providers (no database). Skipped
 * unless both are set:
 *   MYSTERIA_IT_URL     e.g. http://localhost:3213
 *   IT_JWT_SECRET       the made-up secret the server was started with (tokens are minted here)
 * Uses socket.io-client (`socketIoFactory`), the real session, SocketGameConnection and the
 * agreed protocol v2: handshake codes, request ids and replies, rejections with codes, emotes,
 * chat, surrender, rewards, session takeover and token refresh.
 */
import { createHmac, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Session } from '../../../data/types';
import type { Intent } from '../../../domain/intents';
import type { GameSnapshot } from '../../../domain/snapshot';
import type { MatchMessage } from '../../GameConnection';
import { createGameSession, type SessionAuth } from '../createGameSession';
import type { GameSession, GameStart } from '../types';

const URL_ = process.env.MYSTERIA_IT_URL ?? '';
const SECRET = process.env.IT_JWT_SECRET ?? '';
const ISSUER = 'http://127.0.0.1:54321/auth/v1';
const enabled = URL_ !== '' && SECRET.length >= 32;

const b64 = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString('base64url');
function mint(sub: string, expiresInSeconds = 3600): string {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', iss: ISSUER, iat: now, exp: now + expiresInSeconds })}`;
  return `${head}.${b64(createHmac('sha256', SECRET).update(head).digest())}`;
}

class TestAuth implements SessionAuth {
  refreshes = 0;
  constructor(
    readonly userId: string,
    private token = mint(userId),
  ) {}
  getSession = () => Promise.resolve({ userId: this.userId, accessToken: this.token, username: null } as Session);
  onSessionChange = () => () => undefined;
  refreshSession = () => {
    this.refreshes += 1;
    this.token = mint(this.userId);
    return this.getSession();
  };
}

const until = async (what: string, check: () => boolean, ms = 10_000) => {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

const sessions: GameSession[] = [];
function open(auth: SessionAuth): GameSession {
  const s = createGameSession(auth, { serverUrl: URL_, environment: null });
  sessions.push(s);
  return s;
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.close();
});

/** The match as a screen sees it: messages and the latest authoritative board. */
function watch(start: GameStart) {
  const messages: MatchMessage[] = [];
  let board: GameSnapshot = start.snapshot;
  start.connection.subscribe((m) => {
    messages.push(m);
    if (m.type === 'batch' || m.type === 'snapshot') board = m.snapshot;
  });
  return { messages, board: () => board };
}

describe.runIf(enabled)('real server (in-memory providers): protocol v2 end to end', () => {
  it('connects, sees itself online, plays an AI game with request ids, rejections and a surrender', async () => {
    const userId = randomUUID();
    const session = open(new TestAuth(userId));
    await until('connected', () => session.status$.get().connection === 'connected');
    session.refreshOnlinePlayers();
    await until('presence', () => session.onlinePlayers$.get().some((p) => p.isSelf));

    const result = await session.startAIGame('easy');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.start.info).toMatchObject({ isAIGame: true, reason: 'ai' });
    expect(typeof result.start.info.gameId).toBe('string');
    const match = watch(result.start);
    await until('my turn', () => match.board().activeSide === 'self' && match.board().result === null, 20_000);

    // A card the server says is not playable now: refused, matched to the intent, with a code.
    const me = match.board().players.self;
    const playable = match.board().hints?.playable ?? {};
    const refused = me.hand.find((c) => c.instanceId && !(c.instanceId in playable));
    if (refused?.instanceId) {
      const intent: Intent = { type: 'playCard', intentId: 'refuse-1', cardId: refused.instanceId, handIndex: me.hand.indexOf(refused) };
      result.start.connection.send(intent);
      await until('rejection', () => match.messages.some((m) => m.type === 'rejected' && m.intentId === 'refuse-1'));
      const rejected = match.messages.find((m) => m.type === 'rejected' && m.intentId === 'refuse-1') as Extract<MatchMessage, { type: 'rejected' }>;
      expect(rejected.code).not.toBe('TIMEOUT');
      expect(rejected.code).not.toBe('UNKNOWN');
    }

    // End the turn: answered by events, no rejection, no timeout.
    const before = match.messages.length;
    result.start.connection.send({ type: 'endTurn', intentId: 'end-1' });
    await until('turn passed', () => match.board().activeSide === 'opponent' || match.board().result !== null);
    expect(match.messages.slice(before).filter((m) => m.type === 'rejected')).toEqual([]);
    expect(match.board().players.self.cardBack).toBe('sanctum-seal');
    expect(match.board()).toMatchObject({ isAIGame: true, aiDifficulty: 'easy' });

    session.surrender();
    await until('game over', () => match.board().result !== null);
    expect(match.board().result).toMatchObject({ winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' });
    await until('rewards', () => match.messages.some((m) => m.type === 'rewards'));
    expect(session.status$.get().activity).toMatchObject({ kind: 'inGame', over: true });

    // The account is free at once for the next game (no 5 s window any more).
    result.start.connection.close();
    const again = await session.startAIGame('easy');
    expect(again.ok).toBe(true);
    if (again.ok) {
      session.surrender();
      const next = watch(again.start);
      await until('second game over', () => next.board().result !== null);
    }
  }, 60_000);

  it('PvP: matchmaking, emote with reply, chat ownership, surrender for both', async () => {
    const alice = open(new TestAuth(randomUUID()));
    const bob = open(new TestAuth(randomUUID()));
    await until('both connected', () => alice.status$.get().connection === 'connected' && bob.status$.get().connection === 'connected');
    const [a, b] = await Promise.all([alice.findGame(), bob.findGame()]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.start.info.gameId).toBe(b.start.info.gameId);
    const am = watch(a.start);
    const bm = watch(b.start);

    a.start.connection.send({ type: 'emote', intentId: 'e-1', emote: 'wow' } as Intent);
    await until('emote seen by bob', () => bm.messages.some((m) => m.type === 'emote'));
    expect(bm.messages.find((m) => m.type === 'emote')).toMatchObject({ side: 'opponent' });
    expect(am.messages.filter((m) => m.type === 'rejected')).toEqual([]);

    a.start.connection.send({ type: 'chat', intentId: 'c-1', text: 'good luck' } as Intent);
    await until('chat', () => bm.messages.some((m) => m.type === 'chat') && am.messages.some((m) => m.type === 'chat'));
    expect(bm.messages.find((m) => m.type === 'chat')).toMatchObject({ own: false, text: 'good luck' });
    expect(am.messages.find((m) => m.type === 'chat')).toMatchObject({ own: true });

    alice.surrender();
    await until('both over', () => am.board().result !== null && bm.board().result !== null);
    expect(am.board().result).toMatchObject({ winner: 'opponent', reason: 'surrender' });
    expect(bm.board().result).toMatchObject({ winner: 'self', reason: 'surrender' });
  }, 60_000);

  it('a second tab takes the session over; the first stops and does not fight back', async () => {
    const userId = randomUUID();
    const first = open(new TestAuth(userId));
    await until('first connected', () => first.status$.get().connection === 'connected');
    const second = open(new TestAuth(userId));
    await until('second connected', () => second.status$.get().connection === 'connected');
    await until('first replaced', () => first.status$.get().problem === 'sessionReplaced');
    expect(first.status$.get().connection).toBe('closed');
    await new Promise((r) => setTimeout(r, 1500));
    expect(second.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  }, 30_000);

  it('an expired token is refreshed and the handshake retried', async () => {
    const auth = new TestAuth(randomUUID(), undefined);
    const expired = new TestAuth(auth.userId, mint(auth.userId, -120));
    const session = open(expired);
    await until('connected after refresh', () => session.status$.get().connection === 'connected', 15_000);
    expect(expired.refreshes).toBe(1);
  }, 30_000);
});
