import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, SessionEvent } from '../../data/types';
import type { MatchMessage, MatchRewards } from '../GameConnection';
import { FakeClock, FakeSocket } from '../testing/fakes';
import { wev, wireState } from '../testing/wire';
import { createGameSession, type SessionAuth, type SessionEnvironment } from './createGameSession';
import { SESSION_PROBLEM_MESSAGES, type GameSession, type GameStartInfo } from './types';
import { CLIENT_VERSION } from './version';

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

class FakeAuth implements SessionAuth {
  session: Session | null;
  refreshes = 0;
  private listeners = new Set<(s: Session | null, event: SessionEvent) => void>();
  constructor(userId: string | null = 'user-1', token = 'token-1') {
    this.session = userId ? ({ userId, accessToken: token, username: null } as Session) : null;
  }
  getSession = () => Promise.resolve(this.session);
  refreshSession = () => {
    this.refreshes += 1;
    return Promise.resolve(this.session);
  };
  onSessionChange = (listener: (s: Session | null, event: SessionEvent) => void) => {
    this.listeners.add(listener);
    listener(this.session, 'initial');
    return () => {
      this.listeners.delete(listener);
    };
  };
  change(session: Session | null, event: SessionEvent = 'tokenRefreshed') {
    this.session = session;
    for (const l of this.listeners) l(session, event);
  }
}

class FakeEnv implements SessionEnvironment {
  online = true;
  visible = new Set<() => void>();
  onlineListeners = new Set<() => void>();
  onVisible = (l: () => void) => (this.visible.add(l), () => this.visible.delete(l));
  onOnline = (l: () => void) => (this.onlineListeners.add(l), () => this.onlineListeners.delete(l));
  onOffline = () => () => undefined;
  isOnline = () => this.online;
  wake() {
    for (const l of this.visible) l();
  }
}

const started = [wev(1, 'gameStarted', { firstPlayer: 'self' }), wev(2, 'turnStarted', { player: 'self', turnNumber: 1 })];
const state = (seq: number, events: unknown[] = [], extra: Record<string, unknown> = {}, gameId = 'g1') => wireState({ gameId, seq, events, extra });
const finalState = (seq: number, gameId = 'g1') =>
  state(seq, [wev(seq, 'gameOver', { winner: 'self', reason: 'surrender', surrenderedBy: 'opponent' })], { gameOver: true, winner: 0, gameOverReason: 'surrender', surrenderedBy: 'opponent' }, gameId);

async function setup(opts: { auth?: FakeAuth; connect?: FakeSocket['nextConnect'] } = {}) {
  const clock = new FakeClock();
  const auth = opts.auth ?? new FakeAuth();
  const env = new FakeEnv();
  const sockets: FakeSocket[] = [];
  const session: GameSession = createGameSession(auth, {
    serverUrl: 'http://test',
    timers: clock,
    environment: env,
    getUsername: () => Promise.resolve('test_remake_1'),
    socketFactory: (_url, options) => {
      const socket = new FakeSocket(options);
      if (opts.connect) socket.nextConnect = opts.connect;
      sockets.push(socket);
      return socket;
    },
  });
  await flush();
  const socket = () => sockets[sockets.length - 1];
  const starts: GameStartInfo[] = [];
  session.onGameStart((_c, _s, info) => starts.push(info));
  return { clock, auth, env, session, sockets, socket, starts };
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  error.mockRestore();
});

describe('session: connection', () => {
  it('connects with a fresh handshake and asks for players and a running game', async () => {
    const t = await setup();
    expect(t.sockets).toHaveLength(1); // the `initial` session event does not open a second socket
    // §1.1: token, version and protocol only — never a user id or name (L1).
    expect(t.socket().handshakes[0]).toEqual({ token: 'token-1', clientVersion: CLIENT_VERSION, protocolVersion: 2 });
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null, userId: 'user-1', activity: { kind: 'idle' } });
    expect(t.socket().sentNames()).toEqual(['request_online_players', 'attemptReconnect']);
    expect(t.socket().sentOf('attemptReconnect')[0]).toEqual({});
  });

  it('waits for a sign-in, and refuses requests without one', async () => {
    const t = await setup({ auth: new FakeAuth(null) });
    expect(t.sockets).toHaveLength(0);
    expect(t.session.status$.get()).toMatchObject({ connection: 'idle', problem: 'noSession' });
    expect(await t.session.findGame()).toMatchObject({ ok: false, error: { code: 'notSignedIn' } });
    t.auth.change({ userId: 'user-2', accessToken: 'tok' } as Session, 'signedIn');
    await flush();
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', userId: 'user-2' });
  });

  it('counts transport failures and reports the server as unavailable', async () => {
    const t = await setup({ connect: 'transportError' });
    expect(t.session.status$.get()).toMatchObject({ connection: 'connecting', attempts: 1, problem: null });
    t.socket().connect();
    await flush();
    expect(t.session.status$.get()).toMatchObject({ attempts: 2, problem: 'serverUnavailable' });
  });

  it('stops on a refused client version', async () => {
    const t = await setup({ connect: { refuse: 'Client version outdated, please reload' } });
    expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'versionRejected' });
    expect(await t.session.startAIGame('easy')).toMatchObject({ ok: false, error: { code: 'versionRejected' } });
  });

  it('retries a refused handshake with a refreshed session, then gives up', async () => {
    const t = await setup({ connect: { refuse: 'Neplatný token' } });
    expect(t.session.status$.get().connection).toBe('connecting');
    t.clock.advance(1000);
    await flush();
    t.clock.advance(2000);
    await flush();
    expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'authFailed' });
    expect(t.socket().handshakes.length).toBe(3);
    expect(t.auth.refreshes).toBe(2);
  });

  it('hands a refreshed token to the live socket and drops everything on sign-out', async () => {
    const t = await setup();
    t.auth.change({ userId: 'user-1', accessToken: 'token-2' } as Session);
    expect(t.socket().sentOf('auth:refresh')).toEqual([{ token: 'token-2' }]);
    t.auth.change(null, 'signedOut');
    expect(t.socket().disconnectCalls).toBe(1);
    expect(t.session.status$.get()).toMatchObject({ connection: 'idle', problem: 'noSession', userId: null });
  });

  it('streams the online players with the local player marked', async () => {
    const t = await setup();
    t.socket().serverEmit('online_players_update', [
      { id: 'user-1', username: 'test_remake_1', rank: 1000, status: 'online' },
      { id: 'user-2', username: 'test_remake_2', rank: 990, status: 'in_game' },
      { id: 3, username: 'broken' },
    ]);
    expect(t.session.onlinePlayers$.get()).toEqual([
      { userId: 'user-1', username: 'test_remake_1', rank: 1000, status: 'online', isSelf: true },
      { userId: 'user-2', username: 'test_remake_2', rank: 990, status: 'inGame', isSelf: false },
    ]);
    t.socket().serverEmit('online_players_update', { players: [] });
    expect(t.session.onlinePlayers$.get()).toEqual([]);
    t.session.refreshOnlinePlayers();
    expect(t.socket().sentOf('request_online_players')).toHaveLength(1); // throttled (asked on connect)
    t.clock.advance(5000);
    t.session.refreshOnlinePlayers();
    expect(t.socket().sentOf('request_online_players')).toHaveLength(2);
  });

  it('applies v2 presence deltas to the full list and asks for the full list again after a reconnect', async () => {
    const t = await setup();
    expect(t.socket().sentOf('request_online_players')).toHaveLength(1);
    t.socket().serverEmit('online_players_update', [
      { id: 'user-1', username: 'test_remake_1', rank: 1000, status: 'online' },
      { id: 'user-2', username: 'test_remake_2', rank: 990, status: 'online' },
    ]);
    t.socket().serverEmit('online_players_delta', {
      changed: [
        { id: 'user-2', username: 'test_remake_2', rank: 995, status: 'searching' },
        { id: 'user-3', username: 'newcomer', rank: 1000, status: 'online' },
        { id: 4, username: 'broken' },
      ],
      removed: ['user-1', 'nobody'],
    });
    expect(t.session.onlinePlayers$.get()).toEqual([
      { userId: 'user-2', username: 'test_remake_2', rank: 995, status: 'searching', isSelf: false },
      { userId: 'user-3', username: 'newcomer', rank: 1000, status: 'online', isSelf: false },
    ]);
    t.socket().serverEmit('online_players_delta', null);
    expect(t.session.onlinePlayers$.get()).toHaveLength(2);
    t.socket().drop();
    t.socket().acceptConnect();
    expect(t.socket().sentOf('request_online_players')).toHaveLength(2);
  });
});

describe('session: matchmaking and AI games', () => {
  it('finds a PvP game and hands the game over (no gameStarted acknowledgement: v2 sets presence)', async () => {
    const t = await setup();
    t.socket().serverEmit('reconnectFailed');
    const result = t.session.findGame();
    expect(t.session.status$.get().activity.kind).toBe('searching');
    expect(t.socket().sentOf('joinGame')).toEqual([{}]);
    t.socket().serverEmit('joinGameResponse', { status: 'joined', gameId: {} });
    t.socket().serverEmit('gameStarted', 'g1');
    expect(t.socket().sentOf('gameStarted')).toEqual([]);
    t.socket().serverEmit('gameState', state(2, started));
    const r = await result;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.start.info).toEqual({ gameId: 'g1', isAIGame: false, reason: 'matchmaking' });
    expect(r.start.snapshot.seq).toBe(2);
    expect(t.starts).toHaveLength(1);
    expect(t.session.status$.get().activity).toEqual({ kind: 'inGame', gameId: 'g1', isAIGame: false, attached: true, over: false });
  });

  it('cancels a search; a game that starts anyway is labelled unexpected', async () => {
    const t = await setup();
    const result = t.session.findGame();
    t.session.cancelSearch();
    expect(await result).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    expect(t.socket().sentNames()).toContain('cancelSearch');
    t.socket().serverEmit('gameState', state(2, started));
    expect(t.starts[0]).toEqual({ gameId: 'g1', isAIGame: false, reason: 'unexpected' });
  });

  it('starts an AI game from the state that comes before joinGameResponse, with buffered messages after it', async () => {
    const t = await setup();
    const result = t.session.startAIGame('hard');
    expect(t.socket().sentOf('startAIGame')).toEqual([{ difficulty: 'hard' }]);
    t.socket().serverEmit('chatMessage', { sender: 'AI', message: 'Good luck', timestamp: 1 });
    t.socket().serverEmit('gameState', state(2, started));
    t.socket().serverEmit('joinGameResponse', { status: 'joined', gameId: 'g1', isAIGame: true });
    const r = await result;
    if (!r.ok) throw new Error('not ok');
    expect(r.start.info).toEqual({ gameId: 'g1', isAIGame: true, reason: 'ai', difficulty: 'hard' });
    const messages: MatchMessage[] = [];
    r.start.connection.subscribe((m) => messages.push(m));
    expect(messages.map((m) => m.type)).toEqual(['snapshot', 'chat']);
    expect(r.start.snapshot.isAIGame).toBe(true);
  });

  it('gives up an AI start after 15 s (PARITY 18)', async () => {
    const t = await setup();
    const result = t.session.startAIGame('easy');
    t.clock.advance(15_000);
    expect(await result).toMatchObject({ ok: false, error: { code: 'timeout' } });
    expect(t.session.status$.get().activity).toEqual({ kind: 'idle' });
  });

  it('ends a search the server cancelled (the account searched from another socket)', async () => {
    const t = await setup();
    const result = t.session.findGame();
    t.socket().serverEmit('searchCancelled');
    expect(await result).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    expect(t.session.status$.get().activity).toEqual({ kind: 'idle' });
  });

  it('maps join refusals to typed errors', async () => {
    const t = await setup();
    const result = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'legal_acceptance_required', message: 'Accept the terms' });
    expect(await result).toMatchObject({ ok: false, error: { code: 'legalAcceptanceRequired' } });
    const again = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'profile_missing' });
    expect(await again).toMatchObject({ ok: false, error: { code: 'profileMissing' } });
    // PROTOCOL §3.1: the fixed sentences; an AI start while the account searches elsewhere.
    const ai = t.session.startAIGame('easy');
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'already_searching', message: 'You are already searching for a game.' });
    expect(await ai).toMatchObject({ ok: false, error: { code: 'busy' } });
    const inWindow = t.session.startAIGame('easy');
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'already_in_game', message: 'You are already in a game.' });
    expect(await inWindow).toMatchObject({ ok: false, error: { code: 'alreadyInGame' } });
    const unknown = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'server_error', message: 'The game could not be started. Please try again.' });
    expect(await unknown).toMatchObject({ ok: false, error: { code: 'serverError', message: 'The game could not be started. Please try again.' } });
    const anonymous = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'not_authenticated', message: 'Not authenticated.' });
    expect(await anonymous).toMatchObject({ ok: false, error: { code: 'notSignedIn' } });
  });

  it('refuses a second request and a request during a game', async () => {
    const t = await setup();
    void t.session.startAIGame('easy');
    expect(await t.session.findGame()).toMatchObject({ ok: false, error: { code: 'busy' } });
    t.socket().serverEmit('gameState', state(2, started));
    expect(await t.session.startAIGame('easy')).toMatchObject({ ok: false, error: { code: 'alreadyInGame' } });
  });

  it('starts the next game right after the end (the server frees the account at once, no gameEnded)', async () => {
    const t = await setup();
    const first = await (async () => {
      const p = t.session.startAIGame('easy');
      t.socket().serverEmit('gameState', state(2, started));
      return p;
    })();
    if (!first.ok) throw new Error('no game');
    t.socket().serverEmit('gameState', finalState(3));
    expect(t.socket().sentOf('gameEnded')).toEqual([]);
    expect(t.session.status$.get().activity).toMatchObject({ kind: 'inGame', over: true });
    first.start.connection.close();
    expect(t.session.status$.get().activity).toEqual({ kind: 'idle' });
    void t.session.startAIGame('easy');
    expect(t.socket().sentOf('startAIGame')).toHaveLength(2);
    expect(t.clock.pending).toBe(1); // only the AI start timeout
  });
});

describe('session: reconnect, resume, surrender', () => {
  async function inGame() {
    const t = await setup();
    const p = t.session.startAIGame('easy');
    t.socket().serverEmit('gameState', state(2, started));
    const r = await p;
    if (!r.ok) throw new Error('no game');
    const messages: MatchMessage[] = [];
    r.start.connection.subscribe((m) => messages.push(m));
    return { ...t, start: r.start, messages };
  }

  it('returns to the game after a drop with one attemptReconnect carrying its lastEventSeq', async () => {
    const t = await inGame();
    t.socket().drop();
    expect(t.session.status$.get().connection).toBe('reconnecting');
    expect(t.messages.at(-1)).toEqual({ type: 'connection', status: 'reconnecting' });
    t.socket().acceptConnect();
    expect(t.socket().sentOf('attemptReconnect').at(-1)).toEqual({ lastEventSeq: 2 });
    const asked = t.socket().sentOf('attemptReconnect').length;
    t.clock.advance(10_000);
    expect(t.socket().sentOf('attemptReconnect')).toHaveLength(asked); // no retries: the server takes the game over
    t.socket().serverEmit('reconnectedToGame', { gameId: 'g1', gameState: state(4, [wev(3, 'turnEnded', { player: 'self' }), wev(4, 'turnStarted', { player: 'opponent', turnNumber: 2 })]) });
    expect(t.messages.slice(-2).map((m) => m.type)).toEqual(['batch', 'connection']);
    expect(t.messages.at(-1)).toEqual({ type: 'connection', status: 'connected' });
    // The reconnect answer was the resync: the match layer's own request adds nothing.
    t.start.connection.requestResync(4);
    expect(t.socket().sentOf('resync')).toEqual([]);
  });

  it('leaves a game the server no longer has (PARITY 82)', async () => {
    const t = await inGame();
    t.socket().drop();
    t.socket().acceptConnect();
    for (let i = 0; i < 12; i++) {
      t.socket().serverEmit('reconnectFailed');
      t.clock.advance(5000);
    }
    t.socket().serverEmit('reconnectFailed');
    expect(t.messages.at(-1)).toEqual({ type: 'connection', status: 'reconnectFailed' });
    expect(t.session.status$.get().activity).toEqual({ kind: 'idle' });
  });

  it('returns to a running game after a page reload', async () => {
    const t = await setup();
    t.socket().serverEmit('reconnectedToGame', { gameId: 'g9', gameState: state(30, [], {}, 'g9') });
    expect(t.starts).toEqual([{ gameId: 'g9', isAIGame: null, reason: 'reconnect' }]);
    expect(await t.session.attemptReconnect()).toMatchObject({ info: { gameId: 'g9', reason: 'reconnect' } });
  });

  it('resyncs a running game when the tab wakes up', async () => {
    const t = await inGame();
    t.env.wake();
    expect(t.socket().sentOf('resync')).toEqual([{ lastEventSeq: 2 }]);
  });

  it('keeps a game whose screen closed, resumes it, and concedes on request', async () => {
    const t = await inGame();
    t.start.connection.close();
    expect(t.session.status$.get().activity).toMatchObject({ kind: 'inGame', attached: false, over: false });
    t.socket().serverEmit('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })]));
    t.socket().serverEmit('gameState', state(2)); // late: never replaces the newer state (L6)
    const resumed = t.session.resumeGame();
    expect(resumed?.info.reason).toBe('resume');
    expect(resumed?.snapshot.seq).toBe(3);
    t.session.surrender();
    expect(t.socket().sentNames()).toContain('surrender');
  });

  it('concedes a game while offline as soon as it is reachable again', async () => {
    const t = await inGame();
    t.socket().drop();
    t.session.surrender();
    expect(t.socket().sentNames()).not.toContain('surrender');
    t.socket().acceptConnect();
    t.socket().serverEmit('reconnectedToGame', { gameId: 'g1', gameState: state(2) });
    expect(t.socket().sentNames()).toContain('surrender');
  });

  it('notices the end of a game no screen holds', async () => {
    const t = await inGame();
    t.start.connection.close();
    t.socket().serverEmit('gameState', finalState(3));
    expect(t.socket().sentOf('gameEnded')).toEqual([]);
    expect(t.session.status$.get().activity).toEqual({ kind: 'idle' });
  });

  it('closes cleanly: pending requests resolve, the socket and every timer are released', async () => {
    const t = await setup();
    t.auth.change({ userId: 'user-1', accessToken: 'token-2' } as Session); // an auth:refresh in flight
    const pending = t.session.findGame();
    t.session.close();
    t.session.close(); // idempotent
    expect(await pending).toMatchObject({ ok: false, error: { code: 'closed' } });
    expect(t.socket().disconnectCalls).toBe(1);
    expect(t.clock.pending).toBe(0);
    expect(await t.session.startAIGame('easy')).toMatchObject({ ok: false, error: { code: 'closed' } });
  });

  it('releases every timer on close: a retry waiting, a game with a move in flight, a token push answered by a reconnect (L3)', async () => {
    // A kicked socket waits for its retry.
    const kicked = await setup();
    kicked.socket().drop('io server disconnect');
    expect(kicked.clock.pending).toBe(1);
    kicked.session.close();
    expect(kicked.clock.pending).toBe(0);

    // A game screen with a move waiting for its answer.
    const playing = await setup();
    const ai = playing.session.startAIGame('easy');
    playing.socket().serverEmit('gameState', state(2, started));
    const r = await ai;
    if (!r.ok) throw new Error('no game');
    r.start.connection.send({ type: 'endTurn', intentId: 'e1' });
    expect(playing.clock.pending).toBeGreaterThan(0);
    playing.session.close();
    expect(playing.clock.pending).toBe(0);

    // A token push in flight is answered by the reconnect's handshake (it carried the token):
    // the request waiting for it goes on, and no timer is left behind.
    const t = await setup();
    const search = t.session.findGame();
    t.auth.session = { userId: 'user-1', accessToken: 'token-5', username: null } as Session;
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'AUTH_TOKEN_EXPIRED', message: 'expired' });
    await flush();
    expect(t.socket().sentOf('auth:refresh')).toEqual([{ token: 'token-5' }]);
    t.socket().drop();
    t.socket().connect(); // socket.io's own reconnect: a fresh handshake
    await flush();
    expect(t.socket().handshakes.at(-1)).toMatchObject({ token: 'token-5' });
    expect(t.socket().sentOf('joinGame')).toHaveLength(2);
    t.socket().serverEmit('joinGameResponse', { status: 'waiting' });
    t.session.close();
    expect(t.clock.pending).toBe(0);
    expect(await search).toMatchObject({ ok: false, error: { code: 'closed' } });
  });

  it('survives throwing onGameStart listeners', async () => {
    const t = await setup();
    t.session.onGameStart(() => {
      throw new Error('screen bug');
    });
    const p = t.session.startAIGame('easy');
    expect(() => t.socket().serverEmit('gameState', state(2, started))).not.toThrow();
    expect((await p).ok).toBe(true);
  });
});

describe('session: handshake and session contract (server meta)', () => {
  const refuse = (code: string, extra: object = {}) => ({ refuse: 'refused', data: { code, message: 'refused', ...extra } });

  it('asks for a reload when the client or protocol is too old', async () => {
    for (const code of ['CLIENT_OUTDATED', 'PROTOCOL_UNSUPPORTED']) {
      const t = await setup({ connect: refuse(code, { minVersion: '2.1.0' }) });
      expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'versionRejected' });
      expect(SESSION_PROBLEM_MESSAGES.versionRejected).toMatch(/reload/i);
      t.env.wake();
      expect(t.socket().handshakes).toHaveLength(1); // no reconnect from a terminal state
    }
  });

  it('refreshes an expired token and retries once, then asks for a sign-in', async () => {
    const t = await setup({ connect: refuse('AUTH_TOKEN_EXPIRED') });
    expect(t.auth.refreshes).toBe(1);
    t.clock.advance(1000);
    await flush();
    expect(t.socket().handshakes).toHaveLength(2);
    expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'authFailed' });
    expect(t.auth.refreshes).toBe(1);
  });

  it('connects after a refresh fixed the token', async () => {
    const t = await setup({ connect: refuse('AUTH_TOKEN_INVALID') });
    t.socket().nextConnect = 'ok';
    t.clock.advance(1000);
    await flush();
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  });

  it('stops on an incomplete account until the app calls connect()', async () => {
    const t = await setup({ connect: refuse('AUTH_ACCOUNT_REQUIRED') });
    expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'accountRequired' });
    expect(await t.session.findGame()).toMatchObject({ ok: false, error: { code: 'profileMissing' } });
    t.socket().nextConnect = 'ok';
    t.session.connect();
    await flush();
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  });

  it('backs off while the server cannot check tokens', async () => {
    const t = await setup({ connect: refuse('AUTH_UNAVAILABLE') });
    expect(t.session.status$.get()).toMatchObject({ connection: 'connecting', problem: null });
    expect(t.auth.refreshes).toBe(0);
    t.clock.advance(999);
    await flush();
    expect(t.socket().handshakes).toHaveLength(1);
    t.clock.advance(1);
    await flush();
    expect(t.socket().handshakes).toHaveLength(2);
    expect(t.session.status$.get().problem).toBe('serverUnavailable');
    // The banner stays through the next attempts (no flicker, L4) until a connection succeeds.
    const seen: Array<string | null> = [];
    const off = t.session.status$.subscribe((st) => seen.push(st.problem));
    t.clock.advance(2000);
    await flush();
    expect(t.socket().handshakes).toHaveLength(3);
    expect(seen.every((p) => p === 'serverUnavailable')).toBe(true);
    t.socket().nextConnect = 'ok';
    t.clock.advance(4000);
    await flush();
    off();
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  });

  it('keeps retrying, with jitter and a banner, while the server is busy or rate-limits us', async () => {
    for (const code of ['SERVER_BUSY', 'RATE_LIMITED']) {
      const t = await setup({ connect: refuse(code) });
      // A temporary state at once: a banner (never a blocking screen), and no token refresh.
      expect(t.session.status$.get()).toMatchObject({ connection: 'connecting', problem: 'serverUnavailable' });
      expect(SESSION_PROBLEM_MESSAGES.serverUnavailable.length).toBeLessThanOrEqual(40);
      t.clock.advance(999);
      await flush();
      expect(t.socket().handshakes).toHaveLength(1);
      t.clock.advance(1001); // the first retry comes within 1–2 s
      await flush();
      expect(t.socket().handshakes).toHaveLength(2);
      // Many refusals in a row never count as a sign-in failure.
      for (let i = 3; i <= 8; i++) {
        t.clock.advance(60_000);
        await flush();
        expect(t.socket().handshakes).toHaveLength(i);
        expect(t.session.status$.get()).toMatchObject({ connection: 'connecting', problem: 'serverUnavailable' });
      }
      expect(t.auth.refreshes).toBe(0);
      t.socket().nextConnect = 'ok';
      t.clock.advance(60_000);
      await flush();
      expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
      t.session.close();
    }
  });

  it('refreshes once more when the server refuses a rotated token', async () => {
    const t = await setup();
    t.auth.change({ userId: 'user-1', accessToken: 'token-2' } as Session);
    t.socket().ack('auth:refresh', { ok: false, code: 'AUTH_TOKEN_INVALID' });
    expect(t.auth.refreshes).toBe(1);
    t.auth.change({ userId: 'user-1', accessToken: 'token-3' } as Session);
    t.socket().serverEmit('auth:refreshed', { ok: false, code: 'AUTH_TOKEN_INVALID' });
    expect(t.auth.refreshes).toBe(1); // the server's auth:expired takes it from here
    t.socket().ack('auth:refresh', { ok: true, expiresAt: 123 });
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  });

  it('reconnects with a fresh token after auth:expired and the server disconnect', async () => {
    const t = await setup();
    t.socket().serverEmit('auth:expired', { code: 'AUTH_TOKEN_EXPIRED', message: 'expired' });
    expect(t.auth.refreshes).toBe(1);
    t.auth.session = { userId: 'user-1', accessToken: 'token-9', username: null } as Session;
    t.socket().drop('io server disconnect');
    // A kick is retried after 1–2 s (jitter, L4).
    t.clock.advance(999);
    await flush();
    expect(t.socket().handshakes.at(-1)).toMatchObject({ token: 'token-1' });
    t.clock.advance(1001);
    await flush();
    expect(t.socket().handshakes.at(-1)).toMatchObject({ token: 'token-9' });
    expect(t.session.status$.get().connection).toBe('connected');
  });

  it('gives the session up to another tab and never takes it back by itself', async () => {
    const t = await setup();
    const p = t.session.startAIGame('easy');
    t.socket().serverEmit('gameState', state(2, started));
    const r = await p;
    if (!r.ok) throw new Error('no game');
    const messages: MatchMessage[] = [];
    r.start.connection.subscribe((m) => messages.push(m));
    const first = t.socket();
    first.serverEmit('session:replaced', { code: 'SESSION_REPLACED' });
    first.drop('io server disconnect');
    expect(first.disconnectCalls).toBe(1);
    expect(t.session.status$.get()).toMatchObject({ connection: 'closed', problem: 'sessionReplaced' });
    expect(messages.at(-1)).toEqual({ type: 'connection', status: 'lost' });
    t.clock.advance(60_000);
    t.env.wake();
    await flush();
    expect(t.sockets).toHaveLength(1);
    expect(await t.session.findGame()).toMatchObject({ ok: false, error: { code: 'sessionReplaced' } });
    t.session.connect();
    await flush();
    expect(t.sockets).toHaveLength(2);
    expect(t.session.status$.get()).toMatchObject({ connection: 'connected', problem: null });
  });

  it('re-sends a lobby request refused for an expired token, after handing over a fresh one', async () => {
    const t = await setup();
    const ai = t.session.startAIGame('easy');
    t.auth.session = { userId: 'user-1', accessToken: 'token-5', username: null } as Session;
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'AUTH_TOKEN_EXPIRED', message: 'expired', error: 'expired' });
    await flush();
    expect(t.auth.refreshes).toBe(1);
    expect(t.socket().sentOf('auth:refresh')).toEqual([{ token: 'token-5' }]);
    expect(t.socket().sentOf('startAIGame')).toHaveLength(1);
    t.socket().ack('auth:refresh', { ok: true, expiresAt: 1 });
    await flush();
    expect(t.socket().sentOf('startAIGame')).toHaveLength(2);
    t.socket().serverEmit('gameState', state(2, started));
    expect((await ai).ok).toBe(true);
  });

  it('asks for a sign-in when the fresh token is not accepted either', async () => {
    const t = await setup();
    const search = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'AUTH_TOKEN_EXPIRED', message: 'expired' });
    await flush();
    t.clock.advance(5000); // the 1.x server never answers auth:refresh
    expect(await search).toMatchObject({ ok: false, error: { code: 'notSignedIn' } });
  });

  it('maps a rate-limited request and keeps waiting while queued', async () => {
    const t = await setup();
    const search = t.session.findGame();
    t.socket().serverEmit('joinGameResponse', { status: 'waiting' });
    t.clock.advance(1000);
    t.socket().serverEmit('joinGameResponse', { status: 'error', code: 'RATE_LIMITED', message: 'Slow down' });
    expect(await search).toMatchObject({ ok: false, error: { code: 'rateLimited' } });
    const ai = t.session.startAIGame('easy');
    t.socket().serverEmit('error', { message: 'Too many requests', code: 'RATE_LIMITED' });
    expect(await ai).toMatchObject({ ok: false, error: { code: 'rateLimited' } });
  });

  it('delivers rewards recorded late, after the game screen closed', async () => {
    const t = await setup();
    const p = t.session.startAIGame('easy');
    t.socket().serverEmit('gameState', state(2, started));
    const r = await p;
    if (!r.ok) throw new Error('no game');
    t.socket().serverEmit('gameState', finalState(3));
    r.start.connection.close();
    const got: Array<[unknown, string | null]> = [];
    t.session.onRewards((rewards, gameId) => got.push([rewards, gameId]));
    t.socket().serverEmit('rewardEarned', { gameId: 'g1', gold: 15, delayed: true, completedChallenges: [], challengeProgress: [] });
    expect(got).toEqual([[expect.objectContaining({ gold: 15, delayed: true }), 'g1']]);
  });

  it('matches a late reward to the game it names, once, never to the next game (§3.3)', async () => {
    const t = await setup();
    const got: Array<[MatchRewards, string | null]> = [];
    t.session.onRewards((rewards, gameId) => got.push([rewards, gameId]));
    const first = t.session.startAIGame('easy');
    t.socket().serverEmit('gameState', state(2, started));
    const r1 = await first;
    if (!r1.ok) throw new Error('no game');
    const screen1: MatchMessage[] = [];
    r1.start.connection.subscribe((m) => screen1.push(m));
    t.socket().serverEmit('gameState', finalState(3));
    // Not recorded yet: the screen shows it as such (no game id on the wire).
    const notYet = { result: 'win', gold: 0, recorded: false, message: 'Saving…', completedChallenges: [], challengeProgress: [], unlockedCardBacks: [] };
    t.socket().serverEmit('rewardEarned', notYet);
    expect(screen1.filter((m) => m.type === 'rewards').map((m) => m.type === 'rewards' && m.rewards.recorded)).toEqual([false]);
    expect(got.map(([rw, id]) => [rw.recorded, id])).toEqual([[false, 'g1']]);
    r1.start.connection.close();

    const second = t.session.startAIGame('easy');
    t.socket().serverEmit('gameState', state(2, started, {}, 'g2'));
    const r2 = await second;
    if (!r2.ok) throw new Error('no game');
    const screen2: MatchMessage[] = [];
    r2.start.connection.subscribe((m) => screen2.push(m));
    const late = { gameId: 'g1', delayed: true, recorded: true, result: 'win', gold: 50, rewardBlockedReason: null, completedChallenges: [], challengeProgress: [] };
    t.socket().serverEmit('rewardEarned', late);
    t.socket().serverEmit('rewardEarned', late); // a repeat (another server process) is ignored
    expect(got.map(([rw, id]) => [rw.gold, rw.delayed ?? false, id])).toEqual([
      [0, false, 'g1'],
      [50, true, 'g1'],
    ]);
    // The running game's screen never shows the previous game's rewards.
    expect(screen2.filter((m) => m.type === 'rewards')).toEqual([]);
  });
});
