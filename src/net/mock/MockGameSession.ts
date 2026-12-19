/**
 * A `GameSession` without a server, for screens, the playground and tests: the lobby flows
 * (status, online players, search/cancel, AI start, reconnect, resume, surrender) behave like
 * the real session, and every started game is handed over through `onGameStart` with a
 * `GameConnection` the caller supplies (usually a `MockGameConnection` over a script).
 */
import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameConnection, MatchRewards } from '../GameConnection';
import type {
  AIDifficulty,
  GameSession,
  GameStart,
  GameStartInfo,
  GameStartListener,
  GameStartResult,
  OnlinePlayer,
  SessionErrorCode,
  SessionStatus,
} from '../session/types';
import { WritableValueStream } from '../session/valueStream';

export interface MockGameSessionOptions {
  /** Builds the connection and first snapshot of a game that starts. */
  createGame: (info: GameStartInfo) => { connection: GameConnection; snapshot: GameSnapshot };
  userId?: string;
  /** Online players shown in the lobby. */
  players?: OnlinePlayer[];
  /** Time until an opponent is "found" (ms). Default 1500. */
  matchDelayMs?: number;
  /** Time until an AI game starts (ms). Default 300. */
  aiDelayMs?: number;
  /** Make the next requests fail with this code (e.g. `legalAcceptanceRequired`). */
  failWith?: SessionErrorCode | null;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
}

let mockGameCounter = 0;

export class MockGameSession implements GameSession {
  readonly status$: WritableValueStream<SessionStatus>;
  readonly onlinePlayers$: WritableValueStream<readonly OnlinePlayer[]>;
  /** Calls of `surrender()` (tests). */
  surrenders = 0;
  failWith: SessionErrorCode | null;

  private listeners = new Set<GameStartListener>();
  private rewardListeners = new Set<(rewards: MatchRewards, gameId: string | null) => void>();
  private pending: { timer: unknown; resolve: (r: GameStartResult) => void; kind: 'search' | 'ai' } | null = null;
  private game: { start: GameStart; attached: boolean } | null = null;
  private closed = false;

  constructor(private readonly opts: MockGameSessionOptions) {
    const userId = opts.userId ?? 'mock-user';
    this.failWith = opts.failWith ?? null;
    this.status$ = new WritableValueStream<SessionStatus>({ connection: 'connected', activity: { kind: 'idle' }, problem: null, attempts: 0, userId });
    this.onlinePlayers$ = new WritableValueStream<readonly OnlinePlayer[]>(opts.players ?? [{ userId, username: 'You', rank: 1000, status: 'online', isSelf: true }]);
  }

  connect(): void {
    if (this.closed) return;
    this.patch({ connection: 'connected', problem: null, attempts: 0 });
  }

  findGame(): Promise<GameStartResult> {
    return this.request('search', undefined, this.opts.matchDelayMs ?? 1500);
  }

  cancelSearch(): void {
    const pending = this.pending;
    if (!pending || pending.kind !== 'search') return;
    this.clear(pending.timer);
    this.pending = null;
    this.patch({ activity: { kind: 'idle' } });
    pending.resolve({ ok: false, error: { code: 'cancelled', message: 'Search cancelled.' } });
  }

  startAIGame(difficulty: AIDifficulty): Promise<GameStartResult> {
    return this.request('ai', difficulty, this.opts.aiDelayMs ?? 300);
  }

  attemptReconnect(): Promise<GameStart | null> {
    return Promise.resolve(this.game && !this.game.attached ? this.resumeGame() : (this.game?.start ?? null));
  }

  onRewards(listener: (rewards: MatchRewards, gameId: string | null) => void): Unsubscribe {
    this.rewardListeners.add(listener);
    return () => {
      this.rewardListeners.delete(listener);
    };
  }

  /** Delivers a `rewardEarned` (e.g. one recorded late, `delayed: true`) to `onRewards`. */
  pushRewards(rewards: MatchRewards, gameId: string | null = null): void {
    for (const listener of [...this.rewardListeners]) {
      try {
        listener(rewards, gameId);
      } catch (err) {
        log.error('net', 'onRewards listener failed', err);
      }
    }
  }

  onGameStart(listener: GameStartListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  resumeGame(): GameStart | null {
    if (!this.game) return null;
    const info: GameStartInfo = { ...this.game.start.info, reason: 'resume' };
    return this.begin(info);
  }

  surrender(): void {
    if (!this.game) return;
    this.surrenders += 1;
  }

  refreshOnlinePlayers(): void {}

  close(): void {
    this.closed = true;
    if (this.pending) {
      this.clear(this.pending.timer);
      this.pending.resolve({ ok: false, error: { code: 'closed', message: 'The session was closed.' } });
      this.pending = null;
    }
    this.game = null;
    this.listeners.clear();
    this.patch({ connection: 'idle', activity: { kind: 'idle' } });
  }

  // ── test helpers ──────────────────────────────────────────────────────────

  /** Simulates the socket state (`reconnecting`, `closed` with a problem…). */
  setStatus(partial: Partial<SessionStatus>): void {
    this.patch(partial);
  }

  /**
   * Fault scenario: the server refuses our handshake with `SERVER_BUSY` (or a rate limit), as the
   * real session shows it: still (re)connecting, the `serverUnavailable` banner, one more attempt.
   * Call it again for each refused retry; `connect()` ends it.
   */
  serverBusy(): void {
    const s = this.status$.get();
    this.patch({ connection: s.connection === 'idle' || s.connection === 'connecting' ? 'connecting' : 'reconnecting', problem: 'serverUnavailable', attempts: s.attempts + 1 });
  }

  setPlayers(players: OnlinePlayer[]): void {
    this.onlinePlayers$.set(players);
  }

  /** Ends the running game (the screen left the result view). */
  endGame(): void {
    this.game = null;
    this.patch({ activity: { kind: 'idle' } });
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private request(kind: 'search' | 'ai', difficulty: AIDifficulty | undefined, delay: number): Promise<GameStartResult> {
    if (this.closed) return Promise.resolve({ ok: false, error: { code: 'closed', message: 'The session was closed.' } });
    if (this.pending) return Promise.resolve({ ok: false, error: { code: 'busy', message: 'Another game request is already running.' } });
    if (this.game) return Promise.resolve({ ok: false, error: { code: 'alreadyInGame', message: 'You are already in a game.' } });
    if (this.failWith) return Promise.resolve({ ok: false, error: { code: this.failWith, message: `Mock failure: ${this.failWith}` } });
    const now = this.opts.now?.() ?? Date.now();
    this.patch({ activity: kind === 'search' ? { kind: 'searching', since: now } : { kind: 'startingAI', difficulty: difficulty ?? 'medium', since: now } });
    return new Promise((resolve) => {
      const timer = this.set(() => {
        this.pending = null;
        const info: GameStartInfo = {
          gameId: `mock-game-${++mockGameCounter}`,
          isAIGame: kind === 'ai',
          reason: kind === 'ai' ? 'ai' : 'matchmaking',
          ...(difficulty ? { difficulty } : {}),
        };
        const start = this.begin(info);
        resolve(start ? { ok: true, start } : { ok: false, error: { code: 'serverError', message: 'The mock game could not be created.' } });
      }, delay);
      this.pending = { timer, resolve, kind };
    });
  }

  private begin(info: GameStartInfo): GameStart | null {
    let created: { connection: GameConnection; snapshot: GameSnapshot };
    try {
      created = this.opts.createGame(info);
    } catch (err) {
      log.error('net', 'mock createGame failed', err);
      return null;
    }
    const start: GameStart = { connection: created.connection, snapshot: created.snapshot, info };
    this.game = { start, attached: true };
    this.patch({ activity: { kind: 'inGame', gameId: info.gameId, isAIGame: info.isAIGame, attached: true, over: false } });
    for (const listener of [...this.listeners]) {
      try {
        listener(start.connection, start.snapshot, info);
      } catch (err) {
        log.error('net', 'onGameStart listener failed', err);
      }
    }
    return start;
  }

  private patch(partial: Partial<SessionStatus>): void {
    this.status$.set({ ...this.status$.get(), ...partial });
    if (partial.activity) {
      // Like the server's presence (PROTOCOL §3.2): the own row follows what the player does.
      const kind = partial.activity.kind;
      const status: OnlinePlayer['status'] = kind === 'searching' ? 'searching' : kind === 'inGame' && !partial.activity.over ? 'inGame' : 'online';
      const players = this.onlinePlayers$.get();
      if (players.some((p) => p.isSelf && p.status !== status)) this.onlinePlayers$.set(players.map((p) => (p.isSelf ? { ...p, status } : p)));
    }
  }

  private set(fn: () => void, ms: number): unknown {
    return (this.opts.setTimer ?? ((f: () => void, t: number) => setTimeout(f, t)))(fn, ms);
  }

  private clear(handle: unknown): void {
    (this.opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>)))(handle);
  }
}
