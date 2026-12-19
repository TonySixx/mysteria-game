/**
 * The game session: one Socket.IO link per signed-in player (PROTOCOL §1–§3, §6, §10;
 * SECURITY-AUDIT §4.8; ARCHITECTURE §4.2). It owns the socket and every lobby flow, and hands
 * each started game to the match layer as a `SocketGameConnection`.
 *
 *  - Handshake: `auth` is a function, so every (re)connect sends a fresh access token from
 *    `AuthService`; `auth:refresh` is sent when the token is refreshed on a live socket; a
 *    refused handshake is retried once with a refreshed session, a refused version stops.
 *  - Matchmaking and AI games resolve to `GameStartResult` (never reject). Game states that
 *    arrive before `joinGameResponse` (AI games) start the game by themselves — the first
 *    `gameState` of an unknown game IS the start; its `gameId` is used (PvP
 *    `joinGameResponse.gameId` is `{}`, B2). Messages that come before it are buffered.
 *  - Reconnect: socket.io reconnects with backoff; then the session asks the server for the
 *    game once (`attemptReconnect { lastEventSeq }`; the server takes the game over from a
 *    socket it has not noticed dropping). That answer is the game's resync: the session owns
 *    reconnect and resync, the match layer only asks for its own gaps and timeouts. After
 *    every connect it also asks once without a game, so a page reload returns to a running game.
 *  - Presence: the full list once after every connect (`request_online_players`), then the
 *    server's `online_players_delta`s (or full lists from servers without deltas). The server
 *    sets presence by itself; the account is free for a new game as soon as its game ends.
 *  - Tab sleep/wake and network changes trigger a reconnect or a resync.
 * Nothing here throws into callers; listener errors are logged.
 */
import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';
import type { AuthService } from '../../data/services';
import type { Session } from '../../data/types';
import {
  aiInfoOf,
  attemptReconnectPayload,
  authRefreshPayload,
  gameIdOf,
  handshakeAuth,
  readAuthRefreshAck,
  readConnectError,
  isFinalState,
  joinGamePayload,
  readJoinResponse,
  readOnlinePlayers,
  applyOnlinePlayersDelta,
  reconnectState,
  startAIGamePayload,
  wireSeq,
} from '../protocol/lobby';
import type { MatchRewards } from '../GameConnection';
import { SocketGameConnection, type GameLink } from '../protocol/SocketGameConnection';
import { isGameState, rewardsFromWire, serverError } from '../protocol/toDomain';
import type { GameScopedMessageName, WireClientMessageName, WireClientMessages, WireGameState, WireServerMessageName } from '../protocol/wire';
import { realTimers, type Timers } from '../timers';
import { socketIoFactory, type SessionSocket, type SocketFactory } from './socket';
import type {
  AIDifficulty,
  GameSession,
  GameStart,
  GameStartInfo,
  GameStartListener,
  GameStartReason,
  GameStartResult,
  OnlinePlayer,
  SessionActivity,
  SessionError,
  SessionErrorCode,
  SessionStatus,
} from './types';
import { WritableValueStream } from './valueStream';
import { CLIENT_VERSION } from './version';

/**
 * What the session needs from WP-DATA's `AuthService`: the session and its changes, and — when
 * the server refuses our token — a forced refresh. It never signs in or out itself.
 */
export type SessionAuth = Pick<AuthService, 'getSession' | 'onSessionChange'> & Partial<Pick<AuthService, 'refreshSession'>>;

/** Browser hooks (visibility, network). Tests and Node pass their own or null. */
export interface SessionEnvironment {
  onVisible(listener: () => void): Unsubscribe;
  onOnline(listener: () => void): Unsubscribe;
  onOffline(listener: () => void): Unsubscribe;
  isOnline(): boolean;
}

export interface GameSessionOptions {
  /** Game server URL. Default `VITE_SERVER_URL`, else `http://localhost:3001`. */
  serverUrl?: string;
  clientVersion?: string;
  /**
   * @deprecated Ignored: the 2.0 client sends no user id or name; the server takes both from
   * the token and `profiles` (PROTOCOL §1.1). Kept so existing callers still compile.
   */
  getUsername?: (userId: string) => Promise<string | null>;
  socketFactory?: SocketFactory;
  timers?: Timers;
  /** Random source for retry jitter (tests). Default `Math.random`. */
  random?: () => number;
  /** PARITY 18: the AI picker gives up after 15 s. */
  aiStartTimeoutMs?: number;
  /** After `joinGameResponse`, give up when the game does not start within this time. */
  matchStartTimeoutMs?: number;
  /** Passed to every `SocketGameConnection`. */
  intentTimeoutMs?: number;
  /** null disables browser hooks; default: `document`/`window` when present. */
  environment?: SessionEnvironment | null;
  /** false: do not connect until `connect()` is called. Default true. */
  autoConnect?: boolean;
}

const DEFAULTS = {
  aiStartTimeoutMs: 15_000,
  matchStartTimeoutMs: 15_000,
  intentTimeoutMs: 5_000,
};

/** Failed attempts after which the UI should say "server unavailable, wait about a minute". */
const UNAVAILABLE_AFTER_ATTEMPTS = 2;
/** Refused handshakes retried with a refreshed session before giving up. */
const AUTH_RETRIES = 2;
/** How long an `auth:refresh` may stay unanswered (the 1.x server never answers). */
const AUTH_REFRESH_TIMEOUT_MS = 5000;
/** Longest wait between AUTH_UNAVAILABLE retries. */
const UNAVAILABLE_BACKOFF_MAX_MS = 30_000;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** `refreshOnlinePlayers()` asks for the full list at most this often. */
const ONLINE_PLAYERS_MIN_INTERVAL_MS = 5_000;
/** Game ids remembered as finished, to drop their late messages. */
const FINISHED_MEMORY = 32;

/** `joinGameResponse` error codes (PROTOCOL §3.1) → session error codes; others: serverError. */
const JOIN_ERROR_CODES: Partial<Record<string, SessionErrorCode>> = {
  legal_acceptance_required: 'legalAcceptanceRequired',
  profile_missing: 'profileMissing',
  already_in_game: 'alreadyInGame',
  already_searching: 'busy',
  not_authenticated: 'notSignedIn',
};

const ERROR_TEXT: Record<SessionErrorCode, string> = {
  notSignedIn: 'Please sign in first.',
  notConnected: 'Not connected to the game server.',
  busy: 'Another game request is already running.',
  alreadyInGame: 'You are already in a game.',
  cancelled: 'Search cancelled.',
  timeout: 'The game could not be started in time. Please try again.',
  connectionLost: 'The connection to the game server was lost.',
  serverError: 'The game server refused the request.',
  legalAcceptanceRequired: 'Please accept the current Terms of Service first.',
  profileMissing: 'Your player profile is not ready yet. Please try again.',
  rateLimited: 'Too many requests. Please wait a moment and try again.',
  sessionReplaced: 'The game was opened in another tab or device.',
  versionRejected: 'A new version of the game is available. Please reload the page.',
  closed: 'The session was closed.',
};

function sessionError(code: SessionErrorCode, message?: string, details?: string): SessionError {
  return { code, message: message || ERROR_TEXT[code], ...(details ? { details } : {}) };
}

interface PendingRequest {
  kind: 'search' | 'ai';
  difficulty?: AIDifficulty;
  promise: Promise<GameStartResult>;
  resolve: (result: GameStartResult) => void;
  /** The request message went out on the current socket. */
  sent: boolean;
  /** PvP: `joinGameResponse` arrived, the game is being created. */
  matched: boolean;
  /** AI: the request went out before the socket dropped; ask the server for the game first. */
  awaitingProbe: boolean;
  /** The server refused it once for an expired token; it was re-sent with a fresh one. */
  tokenRetried?: boolean;
  timers: unknown[];
}

interface GameRecord {
  gameId: string;
  isAIGame: boolean | null;
  connection: SocketGameConnection;
  over: boolean;
  /** Latest full state, also while no screen holds the game (for `resumeGame`). */
  lastState: WireGameState;
  /** Concede once the game is reachable again (asked while offline). */
  surrenderWhenBack: boolean;
}

interface ReconnectProbe {
  /** The game we try to return to; null = only asking whether the server holds one. */
  gameId: string | null;
  waiters: Array<(start: GameStart | null) => void>;
}

function defaultEnvironment(): SessionEnvironment | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const on = (target: EventTarget, type: string, listener: () => void): Unsubscribe => {
    target.addEventListener(type, listener);
    return () => target.removeEventListener(type, listener);
  };
  return {
    onVisible: (listener) =>
      on(document, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') listener();
      }),
    onOnline: (listener) => on(window, 'online', listener),
    onOffline: (listener) => on(window, 'offline', listener),
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  };
}

function sameActivity(a: SessionActivity, b: SessionActivity): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameStatus(a: SessionStatus, b: SessionStatus): boolean {
  return a.connection === b.connection && a.problem === b.problem && a.attempts === b.attempts && a.userId === b.userId && sameActivity(a.activity, b.activity);
}

function samePlayers(a: readonly OnlinePlayer[], b: readonly OnlinePlayer[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((p, i) => {
    const q = b[i];
    return p.userId === q.userId && p.username === q.username && p.rank === q.rank && p.status === q.status && p.isSelf === q.isSelf;
  });
}

class GameSessionImpl implements GameSession {
  readonly status$ = new WritableValueStream<SessionStatus>(
    { connection: 'idle', activity: { kind: 'idle' }, problem: null, attempts: 0, userId: null },
    sameStatus,
  );
  readonly onlinePlayers$ = new WritableValueStream<readonly OnlinePlayer[]>([], samePlayers);

  private readonly serverUrl: string;
  private readonly clientVersion: string;
  private readonly timers: Timers;
  private readonly random: () => number;
  private readonly factory: SocketFactory;
  private readonly opts: typeof DEFAULTS;
  private readonly env: SessionEnvironment | null;

  private socket: SessionSocket | null = null;
  /** Bumped whenever the socket is replaced; stale async work checks it. */
  private socketEpoch = 0;
  private socketHandlers: Array<[string, (...args: never[]) => void]> = [];
  private user: { userId: string; token: string } | null = null;
  private everConnected = false;
  private authFailures = 0;
  private closed = false;

  private request: PendingRequest | null = null;
  /** The last request that ended without a game (to label a game that starts anyway). */
  private recentRequest: { kind: 'search' | 'ai'; difficulty?: AIDifficulty; at: number } | null = null;
  private game: GameRecord | null = null;
  private finished: string[] = [];
  private buffered: Array<[GameScopedMessageName, unknown]> = [];
  private probe: ReconnectProbe | null = null;
  private lastPlayersRequestAt = -Infinity;
  private gameStartListeners = new Set<GameStartListener>();
  private rewardListeners = new Set<(rewards: MatchRewards, gameId: string | null) => void>();
  /** Game ids whose recorded result was passed on (§3.3: a late repeat is ignored). */
  private rewarded: string[] = [];
  /** Consecutive `auth:refresh` refusals (a second one waits for the server's `auth:expired`). */
  private refreshRefusals = 0;
  /** Backoff for AUTH_UNAVAILABLE / SERVER_BUSY / RATE_LIMITED refusals of the handshake. */
  private unavailableRetries = 0;
  /** The `auth:refresh` in flight (one per token), settled by its ack, `auth:refreshed` or a timeout. */
  private tokenPush: { token: string; done: Promise<boolean>; finish: (reply: unknown) => void; carried: () => void } | null = null;
  private teardown: Unsubscribe[] = [];
  private retryTimer: unknown = null;
  /** An `openSocket` in progress (one at a time). */
  private opening: Promise<void> | null = null;

  constructor(
    private readonly auth: SessionAuth,
    private readonly options: GameSessionOptions = {},
  ) {
    this.serverUrl = options.serverUrl ?? import.meta.env.VITE_SERVER_URL ?? 'http://localhost:3001';
    this.clientVersion = options.clientVersion ?? CLIENT_VERSION;
    this.timers = options.timers ?? realTimers;
    this.random = options.random ?? Math.random;
    this.factory = options.socketFactory ?? socketIoFactory;
    this.opts = {
      aiStartTimeoutMs: options.aiStartTimeoutMs ?? DEFAULTS.aiStartTimeoutMs,
      matchStartTimeoutMs: options.matchStartTimeoutMs ?? DEFAULTS.matchStartTimeoutMs,
      intentTimeoutMs: options.intentTimeoutMs ?? DEFAULTS.intentTimeoutMs,
    };
    this.env = options.environment === undefined ? defaultEnvironment() : options.environment;

    this.teardown.push(this.auth.onSessionChange((session) => this.safely('session change', () => this.onSessionChange(session))));
    if (this.env) {
      this.teardown.push(this.env.onVisible(() => this.safely('wake', () => this.onWake())));
      this.teardown.push(this.env.onOnline(() => this.safely('online', () => this.onWake())));
      this.teardown.push(this.env.onOffline(() => this.safely('offline', () => this.patch({ problem: 'offline' }))));
    }
    if (options.autoConnect !== false) this.connect();
  }

  // ── public API ────────────────────────────────────────────────────────────

  connect(): void {
    if (this.closed || this.opening) return;
    if (this.socket?.connected) return;
    if (this.socket && this.socket.active) return; // socket.io is already retrying
    this.authFailures = 0;
    void this.openSocket();
  }

  findGame(): Promise<GameStartResult> {
    if (this.request?.kind === 'search') return this.request.promise;
    const refused = this.refuseNewRequest();
    if (refused) return Promise.resolve({ ok: false, error: refused });
    const request = this.newRequest('search');
    this.patchActivity({ kind: 'searching', since: this.timers.now() });
    this.sendRequestWhenReady(request);
    return request.promise;
  }

  cancelSearch(): void {
    const request = this.request;
    if (!request || request.kind !== 'search') return;
    if (request.sent) this.emit('cancelSearch', undefined);
    this.finishRequest(request, { ok: false, error: sessionError('cancelled') });
  }

  startAIGame(difficulty: AIDifficulty): Promise<GameStartResult> {
    const refused = this.refuseNewRequest();
    if (refused) return Promise.resolve({ ok: false, error: refused });
    const request = this.newRequest('ai', difficulty);
    this.patchActivity({ kind: 'startingAI', difficulty, since: this.timers.now() });
    request.timers.push(
      this.timers.setTimeout(() => this.finishRequest(request, { ok: false, error: sessionError('timeout', 'The AI game could not be started. Please try again.') }), this.opts.aiStartTimeoutMs),
    );
    this.sendRequestWhenReady(request);
    return request.promise;
  }

  attemptReconnect(): Promise<GameStart | null> {
    if (this.closed || !this.socket?.connected) return Promise.resolve(null);
    if (this.game && !this.game.over) {
      return Promise.resolve(this.game.connection.isClosed ? this.resumeGame() : this.startOf(this.game, 'reconnect'));
    }
    return new Promise((resolve) => this.startProbe(null, resolve));
  }

  onRewards(listener: (rewards: MatchRewards, gameId: string | null) => void): Unsubscribe {
    this.rewardListeners.add(listener);
    return () => {
      this.rewardListeners.delete(listener);
    };
  }

  onGameStart(listener: GameStartListener): Unsubscribe {
    this.gameStartListeners.add(listener);
    return () => {
      this.gameStartListeners.delete(listener);
    };
  }

  resumeGame(): GameStart | null {
    const game = this.game;
    if (this.closed || !game || game.over) return null;
    if (!game.connection.isClosed) game.connection.close();
    const connection = this.newConnection(game.gameId, game.isAIGame);
    game.connection = connection;
    connection.seed(game.lastState);
    if (!this.socket?.connected || this.probe?.gameId === game.gameId) connection.setLink('reconnecting');
    this.patchActivity({ kind: 'inGame', gameId: game.gameId, isAIGame: game.isAIGame, attached: true, over: false });
    return this.startOf(game, 'resume');
  }

  surrender(): void {
    const game = this.game;
    if (!game || game.over) return;
    if (this.socket?.connected && this.probe?.gameId !== game.gameId) this.emit('surrender', undefined);
    else game.surrenderWhenBack = true;
  }

  refreshOnlinePlayers(): void {
    this.requestOnlinePlayers(false);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const off of this.teardown) off();
    this.teardown = [];
    if (this.request) this.finishRequest(this.request, { ok: false, error: sessionError('closed') });
    this.endProbe(null);
    if (this.game && !this.game.connection.isClosed) this.game.connection.setLink('lost');
    this.game = null;
    this.clearRetry();
    this.tokenPush?.finish(undefined); // releases its timer
    this.tokenPush = null;
    this.dropSocket();
    this.gameStartListeners.clear();
    this.rewardListeners.clear();
    this.onlinePlayers$.set([]);
    this.patch({ connection: 'idle', activity: { kind: 'idle' } });
  }

  // ── socket lifecycle ──────────────────────────────────────────────────────

  private openSocket(): Promise<void> {
    if (this.opening) return this.opening;
    this.opening = this.doOpenSocket().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async doOpenSocket(): Promise<void> {
    this.clearRetry();
    const session = await this.auth.getSession().catch(() => null);
    if (this.closed) return;
    if (!session) {
      this.user = null;
      this.patch({ connection: 'idle', problem: 'noSession', userId: null });
      return;
    }
    this.user = { userId: session.userId, token: session.accessToken };
    // A problem already shown stays until the connection succeeds (no banner flicker between
    // retries, review L4).
    const shown = this.status$.get().problem;
    this.patch({
      connection: this.everConnected ? 'reconnecting' : 'connecting',
      problem: shown === 'serverUnavailable' || shown === 'offline' ? shown : null,
      userId: session.userId,
    });
    if (!this.socket) {
      const epoch = ++this.socketEpoch;
      let socket: SessionSocket;
      try {
        socket = await this.factory(this.serverUrl, { auth: (cb) => void this.handshake().then(cb) });
      } catch (err) {
        log.error('net', 'could not create the socket', err);
        this.patch({ connection: 'closed', problem: 'serverUnavailable' });
        return;
      }
      if (this.closed || epoch !== this.socketEpoch) {
        socket.disconnect();
        return;
      }
      this.socket = socket;
      this.attachSocket(socket);
    }
    this.socket.connect();
  }

  private async handshake(): Promise<object> {
    const session = await this.auth.getSession().catch(() => null);
    if (!session) {
      this.user = null;
      return {};
    }
    this.user = { userId: session.userId, token: session.accessToken };
    return handshakeAuth({ token: session.accessToken, clientVersion: this.clientVersion });
  }

  private attachSocket(socket: SessionSocket): void {
    const on = (event: string, handler: (...args: never[]) => void) => {
      const wrapped = (...args: never[]) => this.safely(event, () => handler(...args));
      socket.on(event, wrapped);
      this.socketHandlers.push([event, wrapped]);
    };
    on('connect', () => this.onConnect());
    on('disconnect', (reason: string) => this.onDisconnect(reason));
    on('connect_error', (err: Error) => this.onConnectError(err));

    const server = <K extends WireServerMessageName>(event: K, handler: (payload: unknown) => void) => on(event, handler as (...args: never[]) => void);
    server('gameState', (payload) => this.onGameState(payload));
    server('reconnectedToGame', (payload) => this.onReconnected(payload));
    server('reconnectFailed', () => this.onReconnectFailed());
    server('joinGameResponse', (payload) => this.onJoinResponse(payload));
    server('searchCancelled', () => this.onSearchCancelled());
    server('auth:refreshed', (payload) => this.onAuthRefreshed(payload));
    server('auth:expired', () => this.onAuthExpired());
    server('session:replaced', () => this.onSessionReplaced());
    server('online_players_update', (payload) => this.onlinePlayers$.set(readOnlinePlayers(payload, this.user?.userId ?? null)));
    server('online_players_delta', (payload) => this.onlinePlayers$.set(applyOnlinePlayersDelta(this.onlinePlayers$.get(), payload, this.user?.userId ?? null)));
    server('error', (payload) => this.onServerError(payload));
    server('rewardEarned', (payload) => this.onRewardEarned(payload));
    for (const name of ['opponentDisconnected', 'opponentReconnected', 'gameOver', 'chatMessage', 'emote'] as const) {
      server(name, (payload) => this.routeGameMessage(name, payload));
    }
  }

  private dropSocket(): void {
    const socket = this.socket;
    this.socketEpoch += 1;
    this.socket = null;
    if (!socket) return;
    for (const [event, handler] of this.socketHandlers) socket.off(event, handler);
    this.socketHandlers = [];
    socket.disconnect();
  }

  private onConnect(): void {
    this.everConnected = true;
    this.authFailures = 0;
    this.unavailableRetries = 0;
    this.refreshRefusals = 0;
    // The handshake carried the current token: a push still in flight is answered by it (and
    // its timer released, review L3).
    const push = this.tokenPush;
    this.tokenPush = null;
    push?.carried();
    this.patch({ connection: 'connected', problem: null, attempts: 0 });
    this.requestOnlinePlayers(true);
    const game = this.game;
    if (game && !game.over) {
      // Back in the game we were in: ask for it with what we hold (§6.1).
      this.startProbe(game.gameId, null);
    } else {
      // Maybe the server holds a game for us (page reload, a lost AI start): ask once.
      this.startProbe(null, null);
    }
    const request = this.request;
    if (request?.kind === 'search' && !request.matched) {
      // The server drops a disconnected socket from the queue: search again.
      request.sent = false;
      this.sendRequestWhenReady(request);
    } else if (request?.kind === 'ai' && !request.sent && !request.awaitingProbe) {
      this.sendRequestWhenReady(request);
    }
  }

  private onDisconnect(reason: string): void {
    if (reason === 'io client disconnect') return;
    if (this.status$.get().problem === 'sessionReplaced') return; // never fight the other tab
    this.patch({ connection: 'reconnecting' });
    this.endProbe(null);
    const game = this.game;
    if (game && !game.over && !game.connection.isClosed) game.connection.setLink('reconnecting');
    const request = this.request;
    if (request?.kind === 'ai' && request.sent) {
      // The AI game may exist already: the probe after the reconnect finds it, or we ask again.
      request.sent = false;
      request.awaitingProbe = true;
    }
    // The server closed the socket (kicked or restarted): socket.io does not retry by itself.
    if (reason === 'io server disconnect') this.scheduleRetry(1000 + Math.floor(this.random() * 1000));
  }

  private onConnectError(err: Error): void {
    const socket = this.socket;
    const attempts = this.status$.get().attempts + 1;
    if (socket?.active) {
      // Transport failure: socket.io keeps retrying with backoff.
      const offline = this.env ? !this.env.isOnline() : false;
      this.patch({
        attempts,
        connection: this.everConnected ? 'reconnecting' : 'connecting',
        problem: offline ? 'offline' : attempts >= UNAVAILABLE_AFTER_ATTEMPTS ? 'serverUnavailable' : null,
      });
      return;
    }
    // The server refused the handshake (middleware error): version or authentication.
    if (!this.user) {
      this.patch({ connection: 'idle', problem: 'noSession', userId: null });
      return;
    }
    const refusal = readConnectError(err);
    const connection = this.everConnected ? 'reconnecting' : 'connecting';
    switch (refusal.kind) {
      case 'version': // CLIENT_OUTDATED / PROTOCOL_UNSUPPORTED: only a reload helps
        if (refusal.minVersion) log.warn('net', `the server needs client ${refusal.minVersion}`);
        this.giveUp('versionRejected');
        return;
      case 'account': // AUTH_ACCOUNT_REQUIRED: the app completes the account, then connect()
        this.giveUp('accountRequired');
        return;
      case 'unavailable':
      case 'busy': {
        // AUTH_UNAVAILABLE: the server cannot check tokens right now; ours is fine. SERVER_BUSY /
        // RATE_LIMITED: try again later (shown at once). Never an auth failure: back off, with
        // jitter so a crowd refused together does not come back together.
        this.unavailableRetries += 1;
        const shown = refusal.kind === 'busy' || this.unavailableRetries >= UNAVAILABLE_AFTER_ATTEMPTS;
        this.patch({ attempts, connection, problem: shown ? 'serverUnavailable' : null });
        const base = Math.min(UNAVAILABLE_BACKOFF_MAX_MS, 1000 * 2 ** (this.unavailableRetries - 1));
        this.scheduleRetry(refusal.kind === 'busy' ? base + Math.floor(this.random() * base) : base);
        return;
      }
      case 'token':
      case 'unknown': {
        // Token codes: refresh, then retry once; then sign in again. Uncoded refusals (1.x
        // server, Czech texts) get one more try.
        this.authFailures += 1;
        if (this.authFailures > (refusal.kind === 'token' ? 1 : AUTH_RETRIES)) {
          this.giveUp('authFailed');
          return;
        }
        this.patch({ attempts, connection });
        void this.refreshThenRetry(1000 * this.authFailures);
        return;
      }
    }
  }

  /** Forces a new access token, then reconnects (the handshake reads AuthService again). */
  private async refreshThenRetry(ms: number): Promise<void> {
    const epoch = this.socketEpoch;
    await (this.auth.refreshSession?.() ?? Promise.resolve(null)).catch(() => null);
    if (this.closed || epoch !== this.socketEpoch || !this.user) return;
    this.scheduleRetry(ms);
  }

  private giveUp(problem: 'versionRejected' | 'authFailed' | 'accountRequired' | 'sessionReplaced'): void {
    this.clearRetry();
    this.patch({ connection: 'closed', problem });
    const code: SessionErrorCode =
      problem === 'versionRejected' ? 'versionRejected' : problem === 'accountRequired' ? 'profileMissing' : problem === 'sessionReplaced' ? 'sessionReplaced' : 'notConnected';
    if (this.request) this.finishRequest(this.request, { ok: false, error: sessionError(code) });
    this.endProbe(null);
    if (this.game && !this.game.connection.isClosed) this.game.connection.setLink('lost');
  }

  private scheduleRetry(ms: number): void {
    this.clearRetry();
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null;
      if (this.closed || this.socket?.connected) return;
      void this.openSocket();
    }, ms);
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) this.timers.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private onSessionChange(session: Session | null): void {
    if (this.closed) return;
    if (!session) {
      this.user = null;
      this.dropSocket();
      this.clearRetry();
      if (this.request) this.finishRequest(this.request, { ok: false, error: sessionError('notSignedIn') });
      this.endProbe(null);
      if (this.game && !this.game.connection.isClosed) this.game.connection.setLink('lost');
      this.game = null;
      this.onlinePlayers$.set([]);
      this.patch({ connection: 'idle', problem: 'noSession', attempts: 0, userId: null, activity: { kind: 'idle' } });
      return;
    }
    const previous = this.user;
    if (!previous && this.opening) {
      // The first session (`initial`) while the socket is being opened for it: nothing to redo.
      this.user = { userId: session.userId, token: session.accessToken };
      return;
    }
    if (!previous || previous.userId !== session.userId) {
      // Another account: a new socket (and nothing of the old account's games).
      this.dropSocket();
      this.game = null;
      if (this.request) this.finishRequest(this.request, { ok: false, error: sessionError('notSignedIn') });
      this.user = { userId: session.userId, token: session.accessToken };
      this.patch({ userId: session.userId, activity: { kind: 'idle' } });
      if (this.options.autoConnect !== false || previous) this.connect();
      return;
    }
    if (previous.token !== session.accessToken) {
      this.user = { userId: session.userId, token: session.accessToken };
      // Long-lived socket: hand the server the fresh token (SECURITY-AUDIT §4.8).
      void this.pushToken(session.accessToken);
    }
  }

  /**
   * `auth:refresh {token}` on the live socket; true when the server accepted it. Acked
   * `{ ok: true, expiresAt }` / `{ ok: false, code, message }` (or `auth:refreshed` without an
   * ack); the 1.x server never answers (false after a timeout, not counted as a refusal).
   */
  private pushToken(token: string): Promise<boolean> {
    if (this.tokenPush?.token === token) return this.tokenPush.done;
    const socket = this.socket;
    if (!socket?.connected) return Promise.resolve(false);
    let settle!: (ok: boolean) => void;
    const done = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    let settled = false;
    let timer: unknown = null;
    const finish = (reply: unknown) => {
      if (settled) return;
      settled = true;
      if (timer !== null) this.timers.clearTimeout(timer);
      settle(reply === undefined ? false : this.onAuthRefreshAck(reply));
    };
    const carried = () => {
      if (settled) return;
      settled = true;
      if (timer !== null) this.timers.clearTimeout(timer);
      settle(this.user?.token === token);
    };
    this.tokenPush = { token, done, finish, carried };
    timer = this.timers.setTimeout(() => finish(undefined), AUTH_REFRESH_TIMEOUT_MS);
    socket.emit('auth:refresh', authRefreshPayload(token), (ack: unknown) => this.safely('auth:refresh ack', () => finish(ack ?? null)));
    return done;
  }

  /** `auth:refreshed` (the answer when no ack was given): settles the push in flight. */
  private onAuthRefreshed(payload: unknown): void {
    if (this.tokenPush) this.tokenPush.finish(payload ?? null);
    else this.onAuthRefreshAck(payload);
  }

  private onAuthRefreshAck(payload: unknown): boolean {
    const ack = readAuthRefreshAck(payload);
    if (ack.ok) {
      this.refreshRefusals = 0;
      return true;
    }
    this.refreshRefusals += 1;
    log.warn('net', 'the server refused the refreshed token', ack.code ?? '');
    // Refresh once more; after that the server's `auth:expired` + disconnect take over.
    if (this.refreshRefusals === 1) void (this.auth.refreshSession?.() ?? Promise.resolve(null)).catch(() => null);
    return false;
  }

  /** A lobby request refused for an expired token: refresh, hand the token over, ask again once. */
  private async resendWithFreshToken(request: PendingRequest): Promise<void> {
    const session = await (this.auth.refreshSession?.() ?? this.auth.getSession()).catch(() => null);
    if (this.request !== request || this.closed) return;
    if (!session) {
      this.finishRequest(request, { ok: false, error: sessionError('notSignedIn') });
      return;
    }
    if (this.user && this.user.userId === session.userId) this.user = { userId: session.userId, token: session.accessToken };
    const accepted = await this.pushToken(session.accessToken);
    if (this.request !== request || this.closed) return;
    if (!accepted) {
      this.finishRequest(request, { ok: false, error: sessionError('notSignedIn', 'Your sign-in has expired. Please sign in again.') });
      return;
    }
    this.sendRequestWhenReady(request);
  }

  /** The server will disconnect us shortly (never mid-game): get a fresh token for the reconnect. */
  private onAuthExpired(): void {
    void (this.auth.refreshSession?.() ?? Promise.resolve(null)).catch(() => null);
  }

  /** Another tab or device took the session over: stop here, never reconnect by ourselves. */
  private onSessionReplaced(): void {
    this.giveUp('sessionReplaced');
    this.dropSocket();
    this.onlinePlayers$.set([]);
  }

  /**
   * §3.3: one `rewardEarned` per game; when the result could not be recorded yet it says
   * `recorded: false` and a late one (`delayed`, with its `gameId`) may follow, at most once.
   * A late one belongs to the game it names: the current screen gets it only when it is that
   * game, and a recorded result is passed on once per game id.
   */
  private onRewardEarned(payload: unknown): void {
    if (!isObject(payload)) return;
    const named = typeof payload.gameId === 'string' || typeof payload.gameId === 'number' ? String(payload.gameId) : null;
    const gameId = named ?? this.game?.gameId ?? null;
    if (gameId !== null) {
      if (this.rewarded.includes(gameId)) return; // already shown (a repeat of a late one)
      if (payload.recorded !== false) {
        this.rewarded.push(gameId);
        if (this.rewarded.length > FINISHED_MEMORY) this.rewarded.shift();
      }
    }
    if (this.rewardListeners.size > 0) {
      const rewards = rewardsFromWire(payload as never);
      for (const listener of [...this.rewardListeners]) this.safely('onRewards listener', () => listener(rewards, gameId));
    }
    if (named === null || named === this.game?.gameId) this.routeGameMessage('rewardEarned', payload);
  }

  private onWake(): void {
    if (this.closed) return;
    // Terminal states (version, sign-in, account, replaced) wait for an explicit connect().
    if (this.status$.get().connection === 'closed') return;
    if (this.status$.get().problem === 'offline') this.patch({ problem: null });
    const socket = this.socket;
    if (!socket) {
      if (this.user) void this.openSocket();
      return;
    }
    if (!socket.connected) {
      if (!socket.active) this.connect();
      return;
    }
    // Possibly missed messages while the tab slept: catch up.
    const game = this.game;
    if (game && !game.over && !game.connection.isClosed && this.probe?.gameId !== game.gameId) game.connection.requestResync();
  }

  // ── requests ──────────────────────────────────────────────────────────────

  private refuseNewRequest(): SessionError | null {
    if (this.closed) return sessionError('closed');
    if (!this.user) return sessionError('notSignedIn');
    const problem = this.status$.get().problem;
    if (problem === 'versionRejected') return sessionError('versionRejected');
    if (problem === 'sessionReplaced') return sessionError('sessionReplaced');
    if (problem === 'accountRequired') return sessionError('profileMissing');
    if (this.request) return sessionError('busy');
    if (this.game && !this.game.over) return sessionError('alreadyInGame');
    if (!this.socket?.connected) return sessionError('notConnected');
    return null;
  }

  private newRequest(kind: 'search' | 'ai', difficulty?: AIDifficulty): PendingRequest {
    let resolve!: (result: GameStartResult) => void;
    const promise = new Promise<GameStartResult>((r) => {
      resolve = r;
    });
    const request: PendingRequest = { kind, difficulty, promise, resolve, sent: false, matched: false, awaitingProbe: false, timers: [] };
    this.request = request;
    this.buffered = [];
    return request;
  }

  /** Sends the request once the server can accept it (connected). */
  private sendRequestWhenReady(request: PendingRequest): void {
    if (this.request !== request || request.sent || !this.socket?.connected || !this.user) return;
    // The previous game is over: forget it (the server freed the account at its end).
    if (this.game?.over) this.forgetGame(this.game);
    request.sent = true;
    if (request.kind === 'search') {
      this.emit('joinGame', joinGamePayload());
    } else {
      this.emit('startAIGame', startAIGamePayload(request.difficulty ?? 'medium'));
    }
  }

  private finishRequest(request: PendingRequest, result: GameStartResult): void {
    if (this.request !== request) return;
    this.request = null;
    for (const timer of request.timers) this.timers.clearTimeout(timer);
    if (!result.ok) {
      this.recentRequest = { kind: request.kind, difficulty: request.difficulty, at: this.timers.now() };
      this.buffered = [];
      const activity = this.status$.get().activity;
      if (activity.kind === 'searching' || activity.kind === 'startingAI') this.patchActivity({ kind: 'idle' });
    }
    request.resolve(result);
  }

  private onJoinResponse(payload: unknown): void {
    const response = readJoinResponse(payload);
    const request = this.request;
    if (response.error && request && !request.matched) {
      // Agreed refusal (BACKEND-DESIGN §10 §2): always answered, with a code.
      const { code, message } = response.error;
      if (code === 'already_searching' && request.kind === 'search') return; // queued already: keep waiting
      if (code === 'AUTH_TOKEN_EXPIRED' && !request.tokenRetried) {
        request.tokenRetried = true;
        request.sent = false;
        void this.resendWithFreshToken(request);
        return;
      }
      const sessionCode: SessionErrorCode = JOIN_ERROR_CODES[code] ?? (code.toUpperCase() === 'RATE_LIMITED' ? 'rateLimited' : 'serverError');
      this.finishRequest(request, { ok: false, error: sessionError(sessionCode, sessionCode === 'serverError' ? message ?? undefined : undefined, code) });
      return;
    }
    if (!response.joined || !request || request.kind !== 'search' || request.matched) return;
    request.matched = true;
    // `createGame` runs after this reply; if it fails no game state ever comes.
    request.timers.push(
      this.timers.setTimeout(
        () => this.finishRequest(request, { ok: false, error: sessionError('serverError', 'The match could not be started. Please search again.') }),
        this.opts.matchStartTimeoutMs,
      ),
    );
  }

  /** The server took us out of the queue (the account searched again from another socket). */
  private onSearchCancelled(): void {
    const request = this.request;
    if (request?.kind === 'search' && !request.matched) this.finishRequest(request, { ok: false, error: sessionError('cancelled') });
  }

  private onServerError(payload: unknown): void {
    const request = this.request;
    const game = this.game;
    if (request && (!game || game.over)) {
      const error = serverError(payload);
      const text = `${error.message} ${error.details ?? ''}`;
      if (error.code === 'rateLimited') {
        this.finishRequest(request, { ok: false, error: sessionError('rateLimited') });
      } else if (/legal/i.test(text)) {
        this.finishRequest(request, { ok: false, error: sessionError('legalAcceptanceRequired', undefined, text.trim()) });
      } else {
        this.finishRequest(request, { ok: false, error: sessionError('serverError', error.message, error.details ?? undefined) });
      }
      return;
    }
    this.routeGameMessage('error', payload);
  }

  // ── games ─────────────────────────────────────────────────────────────────

  private onGameState(payload: unknown): void {
    if (!isGameState(payload)) {
      log.warn('net', 'dropped a malformed gameState');
      return;
    }
    const gameId = String(payload.gameId);
    const game = this.game;
    if (game && game.gameId === gameId) {
      this.feed(game, 'gameState', payload);
      return;
    }
    if (this.finished.includes(gameId)) return;
    if (isFinalState(payload)) return; // the end of a game we never knew: nothing to show
    this.startGame(gameId, payload, false);
  }

  private onReconnected(payload: unknown): void {
    const state = reconnectState(payload);
    const gameId = gameIdOf(payload, true);
    if (!isGameState(state) || !gameId) {
      log.warn('net', 'dropped a malformed reconnectedToGame');
      return;
    }
    const game = this.game;
    if (game && game.gameId === gameId) {
      this.feed(game, 'reconnectedToGame', payload);
      if (game.surrenderWhenBack && !game.over) {
        game.surrenderWhenBack = false;
        this.emit('surrender', undefined);
      }
      this.endProbe(game.connection.isClosed ? null : this.startOf(game, 'reconnect'));
      return;
    }
    if (this.finished.includes(gameId) && !(this.probe && this.probe.gameId === null)) return;
    const start = this.startGame(gameId, state, true);
    this.endProbe(start);
  }

  private onReconnectFailed(): void {
    const probe = this.probe;
    if (!probe) return;
    if (probe.gameId === null) {
      this.endProbe(null);
      // An AI start that went out before a disconnect and was lost: ask again.
      const request = this.request;
      if (request?.kind === 'ai' && request.awaitingProbe) {
        request.awaitingProbe = false;
        this.sendRequestWhenReady(request);
      }
      return;
    }
    // Gone: the game ended while we were away, or the server restarted (PARITY 82). The server
    // takes a game over from a socket it has not noticed dropping, so one answer is final.
    const game = this.game;
    this.endProbe(null);
    if (game && game.gameId === probe.gameId) {
      if (!game.connection.isClosed) game.connection.setLink('reconnectFailed');
      this.forgetGame(game);
      this.patchActivity({ kind: 'idle' });
    }
  }

  private startProbe(gameId: string | null, waiter: ((start: GameStart | null) => void) | null): void {
    if (this.probe) {
      if (waiter) this.probe.waiters.push(waiter);
      return;
    }
    this.probe = { gameId, waiters: waiter ? [waiter] : [] };
    const game = gameId ? this.game : null;
    this.emit('attemptReconnect', attemptReconnectPayload(game ? game.connection.lastSeq : null));
  }

  private endProbe(start: GameStart | null): void {
    const probe = this.probe;
    if (!probe) return;
    this.probe = null;
    for (const waiter of probe.waiters) {
      try {
        waiter(start);
      } catch (err) {
        log.warn('net', 'attemptReconnect waiter failed', err);
      }
    }
  }

  private startGame(gameId: string, state: WireGameState, reconnect: boolean): GameStart | null {
    const old = this.game;
    if (old) {
      if (!old.over) log.warn('net', `the server moved us from game ${old.gameId} to ${gameId}`);
      if (!old.connection.isClosed) old.connection.setLink('lost');
      this.forgetGame(old);
    }
    const request = this.request;
    let reason: GameStartReason;
    let isAIGame: boolean | null;
    let difficulty: AIDifficulty | undefined;
    if (request) {
      // A game the server returned us to while a request ran (e.g. the AI game created just
      // before the socket dropped) answers that request.
      reason = reconnect ? 'reconnect' : request.kind === 'ai' ? 'ai' : 'matchmaking';
      isAIGame = request.kind === 'ai' ? true : reconnect ? null : false;
      difficulty = request.difficulty;
    } else if (reconnect) {
      reason = 'reconnect';
      isAIGame = null;
    } else {
      // E.g. matched just as the search was cancelled, or the AI start timed out first.
      const recent = this.recentRequest && this.timers.now() - this.recentRequest.at < 60_000 ? this.recentRequest : null;
      reason = 'unexpected';
      isAIGame = recent ? recent.kind === 'ai' : null;
      difficulty = recent?.difficulty;
    }
    // The view names it once the server sends `isAIGame` / `aiDifficulty` (agreed contract).
    const named = aiInfoOf(state);
    if (named.isAIGame !== null) isAIGame = named.isAIGame;
    if (named.difficulty) difficulty = named.difficulty;

    const connection = this.newConnection(gameId, isAIGame);
    const record: GameRecord = { gameId, isAIGame, connection, over: false, lastState: state, surrenderWhenBack: false };
    this.game = record;
    if (reconnect) connection.receive('reconnectedToGame', { gameId, gameState: state });
    else connection.receive('gameState', state);
    if (!connection.snapshot) {
      log.warn('net', `could not start game ${gameId}`);
      this.game = null;
      return null;
    }
    // Messages that came before the first state (chat greeting…) follow it.
    const buffered = this.buffered;
    this.buffered = [];
    for (const [name, payload] of buffered) connection.receive(name, payload);
    record.over = connection.isOver;
    this.patchActivity({ kind: 'inGame', gameId, isAIGame, attached: true, over: record.over });

    const info: GameStartInfo = { gameId, isAIGame, reason, ...(difficulty ? { difficulty } : {}) };
    const start: GameStart = { connection, snapshot: connection.snapshot, info };
    if (request) this.finishRequest(request, { ok: true, start });
    for (const listener of [...this.gameStartListeners]) {
      try {
        listener(connection, start.snapshot, info);
      } catch (err) {
        log.error('net', 'onGameStart listener failed', err);
      }
    }
    return start;
  }

  private newConnection(gameId: string, isAIGame: boolean | null): SocketGameConnection {
    const link: GameLink = {
      emit: (name, payload) => this.emit(name, payload),
    };
    const connection: SocketGameConnection = new SocketGameConnection({
      gameId,
      isAIGame,
      link,
      timers: this.timers,
      // The handshake asks for protocol 2: answers come by request id, never by order.
      echo: true,
      intentTimeoutMs: this.opts.intentTimeoutMs,
      onGameOver: () => this.onGameOver(gameId),
      onClose: () => this.onConnectionClosed(gameId, connection),
    });
    return connection;
  }

  /** A message of the current game: to its connection, or kept for `resumeGame`. */
  private feed(game: GameRecord, name: 'gameState' | 'reconnectedToGame', payload: unknown): void {
    const state = name === 'gameState' ? payload : reconnectState(payload);
    // Kept for `resumeGame`: never replaced by an older (late) state (review L6).
    if (isGameState(state) && !(game.lastState && wireSeq(state) < wireSeq(game.lastState))) game.lastState = state;
    if (!game.connection.isClosed) {
      game.connection.receive(name, payload);
      return;
    }
    // No screen holds the game: still notice its end.
    if (isFinalState(state)) this.onGameOver(game.gameId);
  }

  private routeGameMessage(name: GameScopedMessageName, payload: unknown): void {
    const game = this.game;
    if (game && !game.connection.isClosed) {
      game.connection.receive(name, payload);
      return;
    }
    if (this.request && !game) {
      this.buffered.push([name, payload]);
      return;
    }
    if (name === 'error') log.warn('net', 'server error outside a game', serverError(payload).message);
  }

  private onGameOver(gameId: string): void {
    const game = this.game;
    if (!game || game.gameId !== gameId || game.over) return;
    game.over = true;
    this.remember(gameId);
    if (game.connection.isClosed) {
      this.game = null;
      this.patchActivity({ kind: 'idle' });
    } else {
      this.patchActivity({ kind: 'inGame', gameId, isAIGame: game.isAIGame, attached: true, over: true });
    }
  }

  private onConnectionClosed(gameId: string, connection: SocketGameConnection): void {
    const game = this.game;
    if (!game || game.gameId !== gameId || game.connection !== connection) return;
    if (game.over || connection.isOver) {
      this.forgetGame(game);
      this.patchActivity({ kind: 'idle' });
    } else {
      // The screen let go of a running game: it stays on the server (resume or surrender).
      this.patchActivity({ kind: 'inGame', gameId, isAIGame: game.isAIGame, attached: false, over: false });
    }
  }

  private forgetGame(game: GameRecord): void {
    this.remember(game.gameId);
    if (this.game === game) this.game = null;
  }

  private remember(gameId: string): void {
    if (this.finished.includes(gameId)) return;
    this.finished.push(gameId);
    if (this.finished.length > FINISHED_MEMORY) this.finished.shift();
  }

  private startOf(game: GameRecord, reason: GameStartReason): GameStart | null {
    const snapshot = game.connection.snapshot;
    if (!snapshot) return null;
    return { connection: game.connection, snapshot, info: { gameId: game.gameId, isAIGame: game.isAIGame, reason } };
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  private requestOnlinePlayers(force: boolean): void {
    if (!this.socket?.connected) return;
    const now = this.timers.now();
    if (!force && now - this.lastPlayersRequestAt < ONLINE_PLAYERS_MIN_INTERVAL_MS) return;
    this.lastPlayersRequestAt = now;
    this.emit('request_online_players', undefined);
  }

  private emit<K extends WireClientMessageName>(name: K, payload: WireClientMessages[K]): boolean {
    const socket = this.socket;
    if (!socket?.connected) return false;
    if (payload === undefined) socket.emit(name);
    else socket.emit(name, payload);
    return true;
  }

  private patch(partial: Partial<SessionStatus>): void {
    this.status$.set({ ...this.status$.get(), ...partial });
  }

  private patchActivity(activity: SessionActivity): void {
    this.patch({ activity });
  }

  private safely(what: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      log.error('net', `session: ${what} failed`, err);
    }
  }
}

/**
 * Creates the player's game session. One per signed-in app instance; it connects by itself
 * when a Supabase session exists and follows sign-in/sign-out through `auth`.
 */
export function createGameSession(auth: SessionAuth, options?: GameSessionOptions): GameSession {
  return new GameSessionImpl(auth, options);
}
