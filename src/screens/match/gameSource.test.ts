import { describe, expect, it, vi } from 'vitest';
import { createSnapshot } from '../../domain/snapshot';
import type { GameConnection } from '../../net/GameConnection';
import { claimGame, type GameSessionModule, type SessionLike, type StartedGame } from './gameSource';

function connection(): GameConnection {
  return { subscribe: () => () => undefined, send: () => undefined, requestResync: () => undefined, close: vi.fn<() => void>() };
}

function start(gameId = 'g1'): StartedGame {
  return { connection: connection(), snapshot: createSnapshot({ gameId }), info: { gameId, isAIGame: false, reason: 'matchmaking' } };
}

function mod(opts: { started?: StartedGame | null; session?: Partial<SessionLike> | null; later?: StartedGame | null }): GameSessionModule {
  let pending = opts.started ?? null;
  const session: SessionLike | null =
    opts.session === null
      ? null
      : {
          resumeGame: () => null,
          attemptReconnect: async () => {
            pending = opts.later ?? null;
            return opts.later ?? null;
          },
          ...opts.session,
        };
  return {
    getGameSession: () => session,
    takeStartedGame: () => {
      const s = pending;
      pending = null;
      return s;
    },
  };
}

const instant = { sleep: () => Promise.resolve(), sessionWaitMs: 0 };

describe('claimGame', () => {
  it('takes the game the holder captured', async () => {
    const s = start();
    await expect(claimGame(mod({ started: s }), instant)).resolves.toEqual({ kind: 'game', start: s, how: 'started' });
  });

  it('resumes a running game whose screen was closed', async () => {
    const s = start();
    const onRejoining = vi.fn();
    await expect(claimGame(mod({ session: { resumeGame: () => s } }), { ...instant, onRejoining })).resolves.toEqual({ kind: 'game', start: s, how: 'resumed' });
    expect(onRejoining).not.toHaveBeenCalled();
  });

  it('asks the server after a reload, says so, and claims the announced start only once', async () => {
    const s = start();
    const m = mod({ later: s });
    const onRejoining = vi.fn();
    await expect(claimGame(m, { ...instant, onRejoining })).resolves.toEqual({ kind: 'game', start: s, how: 'rejoined' });
    expect(onRejoining).toHaveBeenCalledTimes(1);
    expect(m.takeStartedGame()).toBeNull();
  });

  it('closes a second, different start announced meanwhile', async () => {
    const s = start('g1');
    const other = start('g2');
    const m = mod({ session: { attemptReconnect: async () => s } });
    m.takeStartedGame = vi.fn<() => StartedGame | null>().mockReturnValueOnce(null).mockReturnValueOnce(other);
    await expect(claimGame(m, instant)).resolves.toMatchObject({ start: s });
    expect(other.connection.close).toHaveBeenCalled();
  });

  it('finds nothing without a running game, a session or the holder', async () => {
    await expect(claimGame(mod({}), instant)).resolves.toEqual({ kind: 'none' });
    await expect(claimGame(mod({ session: null }), instant)).resolves.toEqual({ kind: 'none' });
    await expect(claimGame(null, instant)).resolves.toEqual({ kind: 'none' });
  });

  it('after a reload waits for the socket: the session announces the game once connected', async () => {
    const s = start();
    let polls = 0;
    const attemptReconnect = vi.fn(async () => null);
    const status$ = { get: () => ({ connection: 'connecting' }), subscribe: () => () => undefined } as unknown as NonNullable<SessionLike['status$']>;
    const m = mod({ session: { status$, attemptReconnect } });
    const take = m.takeStartedGame;
    m.takeStartedGame = () => (++polls === 4 ? s : take());
    await expect(claimGame(m, { ...instant, rejoinTimeoutMs: 10_000 })).resolves.toEqual({ kind: 'game', start: s, how: 'rejoined' });
    expect(attemptReconnect).not.toHaveBeenCalled();
  });

  it('stops waiting when the session is closed', async () => {
    const status$ = { get: () => ({ connection: 'closed' }), subscribe: () => () => undefined } as unknown as NonNullable<SessionLike['status$']>;
    await expect(claimGame(mod({ session: { status$ } }), { ...instant, rejoinTimeoutMs: 10_000 })).resolves.toEqual({ kind: 'none' });
  });

  it('gives up on a server that does not answer', async () => {
    const m = mod({ session: { attemptReconnect: () => new Promise(() => undefined) } });
    await expect(claimGame(m, { ...instant, rejoinTimeoutMs: 1 })).resolves.toEqual({ kind: 'none' });
  });
});
