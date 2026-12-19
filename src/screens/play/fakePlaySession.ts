/**
 * A scriptable game session for the menus' tests and the `?v2=1&dev=menus` gallery (not used by
 * the app). Requests stay pending until the test settles them with `resolveStart`.
 */
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import type { GameConnection } from '../../net/GameConnection';
import { IDLE_STATUS } from './gameSession';
import type { AIDifficulty, GameStart, GameStartResult, OnlinePlayer, PlaySession, SessionError, SessionStatus, ValueStream } from './sessionTypes';

class Stream<T> implements ValueStream<T> {
  private readonly listeners = new Set<(value: T) => void>();
  constructor(private value: T) {}
  readonly get = (): T => this.value;
  readonly subscribe = (listener: (value: T) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(value: T): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }
}

export interface FakePlaySession extends PlaySession {
  /** Method names in call order (`findGame`, `startAIGame:hard`, `cancelSearch`, …). */
  readonly calls: string[];
  setStatus(patch: Partial<SessionStatus>): void;
  setPlayers(players: readonly OnlinePlayer[]): void;
  /** Settles the pending `findGame` / `startAIGame`. */
  resolveStart(result: GameStartResult): void;
  /** What `attemptReconnect` answers (default null). */
  reconnectResult: GameStart | null;
  /** `startAIGame` / `findGame` answer at once with this instead of waiting. */
  autoResult: GameStartResult | null;
}

/** A started game for tests: names and heroes only (the menus show nothing else). */
export function fakeGameStart(options: { self?: string; opponent?: string; selfHero?: string; opponentHero?: string; ai?: boolean; difficulty?: AIDifficulty } = {}): GameStart {
  const snapshot: GameSnapshot = createSnapshot({
    gameId: 'game-1',
    isAIGame: options.ai ?? false,
    aiDifficulty: options.difficulty,
    players: {
      self: createPlayer('self', { username: options.self ?? 'Lumen', hero: createHero({ image: options.selfHero ?? 'seer' }) }),
      opponent: createPlayer('opponent', { username: options.opponent ?? 'Morrow', hero: createHero({ image: options.opponentHero ?? 'warrior' }) }),
    },
  });
  return {
    connection: { isClosed: false } as unknown as GameConnection,
    snapshot,
    info: { gameId: 'game-1', isAIGame: options.ai ?? false, reason: options.ai ? 'ai' : 'matchmaking', difficulty: options.difficulty },
  };
}

export const sessionError = (code: SessionError['code'], message = '', details?: string): SessionError => ({ code, message, details });

export function createFakePlaySession(initial: Partial<SessionStatus> = {}): FakePlaySession {
  const status = new Stream<SessionStatus>({ ...IDLE_STATUS, connection: 'connected', userId: 'user-fake-1', ...initial });
  const players = new Stream<readonly OnlinePlayer[]>([]);
  const calls: string[] = [];
  let pending: ((result: GameStartResult) => void) | null = null;

  const patch = (next: Partial<SessionStatus>) => status.set({ ...status.get(), ...next });

  const start = (activity: SessionStatus['activity']): Promise<GameStartResult> => {
    if (session.autoResult) return Promise.resolve(session.autoResult);
    patch({ activity });
    return new Promise<GameStartResult>((resolve) => {
      pending = resolve;
    });
  };

  const session: FakePlaySession = {
    calls,
    reconnectResult: null,
    autoResult: null,
    status$: status,
    onlinePlayers$: players,
    connect: () => {
      calls.push('connect');
    },
    findGame: () => {
      calls.push('findGame');
      return start({ kind: 'searching', since: Date.now() });
    },
    cancelSearch: () => {
      calls.push('cancelSearch');
      patch({ activity: { kind: 'idle' } });
      pending?.({ ok: false, error: sessionError('cancelled') });
      pending = null;
    },
    startAIGame: (difficulty) => {
      calls.push(`startAIGame:${difficulty}`);
      return start({ kind: 'startingAI', difficulty, since: Date.now() });
    },
    attemptReconnect: () => {
      calls.push('attemptReconnect');
      return Promise.resolve(session.reconnectResult);
    },
    resumeGame: () => session.reconnectResult,
    surrender: () => {
      calls.push('surrender');
      patch({ activity: { kind: 'idle' } });
    },
    refreshOnlinePlayers: () => {
      calls.push('refreshOnlinePlayers');
    },
    setStatus: patch,
    setPlayers: (list) => players.set(list),
    resolveStart: (result) => {
      const resolve = pending;
      pending = null;
      if (result.ok) patch({ activity: { kind: 'inGame', gameId: result.start.info.gameId, isAIGame: result.start.info.isAIGame, attached: false, over: false } });
      else patch({ activity: { kind: 'idle' } });
      resolve?.(result);
    },
  };
  return session;
}
