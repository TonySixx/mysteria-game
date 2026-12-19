import { describe, expect, it, vi } from 'vitest';
import type { GameSession, GameStartListener, SessionStatus } from '../net/session';
import { GameSessionHolder, sessionNotice } from './gameSession';

function fakeSession() {
  let listener: GameStartListener | null = null;
  const statusListeners = new Set<(s: SessionStatus) => void>();
  const session = {
    status$: {
      get: () => null,
      subscribe: (l: (s: SessionStatus) => void) => {
        statusListeners.add(l);
        return () => statusListeners.delete(l);
      },
    },
    close: vi.fn(),
    onGameStart: vi.fn((l: GameStartListener) => {
      listener = l;
      return () => {
        listener = null;
      };
    }),
  };
  const fire = (gameId: string) => {
    const connection = { close: vi.fn() };
    listener?.(connection as never, { gameId } as never, { gameId, isAIGame: true, reason: 'ai' });
    return connection;
  };
  const activity = (kind: 'idle' | 'searching' | 'startingAI') => {
    const a = kind === 'idle' ? { kind } : kind === 'searching' ? { kind, since: 0 } : { kind, difficulty: 'easy' as const, since: 0 };
    for (const l of statusListeners) l({ connection: 'connected', activity: a, problem: null, attempts: 0, userId: 'a' });
  };
  return { session: session as unknown as GameSession, raw: session, fire, activity };
}

const services = () => ({ auth: {}, profile: { getMyProfile: () => Promise.resolve({ username: 'x' }) } }) as never;
const session = (userId: string) => ({ userId, accessToken: 't', acceptedTermsVersion: null, privacyVersionSeen: null }) as never;

describe('game session holder', () => {
  it('creates on sign-in, closes on sign-out and on account switch', () => {
    const made: ReturnType<typeof fakeSession>[] = [];
    const holder = new GameSessionHolder(() => {
      const s = fakeSession();
      made.push(s);
      return s.session;
    }, services);
    holder.sync(null);
    expect(made).toHaveLength(0);
    holder.sync(session('a'));
    holder.sync(session('a'));
    expect(made).toHaveLength(1);
    holder.sync(session('b'));
    expect(made[0].raw.close).toHaveBeenCalledOnce();
    expect(made).toHaveLength(2);
    holder.sync(null);
    expect(made[1].raw.close).toHaveBeenCalledOnce();
    expect(holder.get().session).toBeNull();
  });

  it('keeps a game start until it is claimed, once', () => {
    let current: ReturnType<typeof fakeSession> | null = null;
    const holder = new GameSessionHolder(() => {
      current = fakeSession();
      return current.session;
    }, services);
    holder.sync(session('a'));
    const first = current!.fire('g1');
    const second = current!.fire('g2');
    expect(first.close).toHaveBeenCalledOnce();
    expect(holder.takeStartedGame()?.info.gameId).toBe('g2');
    expect(holder.takeStartedGame()).toBeNull();
    expect(second.close).not.toHaveBeenCalled();
  });

  it('closes an unclaimed game connection on sign-out and notifies subscribers', () => {
    let current: ReturnType<typeof fakeSession> | null = null;
    const holder = new GameSessionHolder(() => {
      current = fakeSession();
      return current.session;
    }, services);
    const seen = vi.fn();
    holder.subscribe(seen);
    holder.sync(session('a'));
    const conn = current!.fire('g1');
    holder.sync(null);
    expect(conn.close).toHaveBeenCalledOnce();
    expect(holder.takeStartedGame()).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
  });
});

describe('session notices', () => {
  const status = (over: Partial<SessionStatus>): SessionStatus => ({ connection: 'connected', activity: { kind: 'idle' }, problem: null, attempts: 0, userId: 'a', ...over });

  it('blocks for problems the player must act on, banners for ones that heal', () => {
    expect(sessionNotice(null)).toBeNull();
    expect(sessionNotice(status({}))).toBeNull();
    for (const problem of ['sessionReplaced', 'versionRejected', 'authFailed', 'accountRequired'] as const) {
      expect(sessionNotice(status({ connection: 'closed', problem }))).toEqual({ kind: 'block', problem });
    }
    expect(sessionNotice(status({ problem: 'offline', connection: 'reconnecting' }))).toEqual({ kind: 'banner', problem: 'offline' });
    expect(sessionNotice(status({ problem: 'serverUnavailable', connection: 'reconnecting' }))).toEqual({ kind: 'banner', problem: 'serverUnavailable' });
    expect(sessionNotice(status({ connection: 'reconnecting' }))).toEqual({ kind: 'banner', problem: 'reconnecting' });
  });
});

describe('factory swap (dev ?mock=1)', () => {
  it('re-creates the signed-in session with the new factory and closes the old one', () => {
    const first = fakeSession();
    const second = fakeSession();
    const holder = new GameSessionHolder(() => first.session, services);
    holder.sync(session('a'));
    holder.useFactory(() => second.session);
    expect(first.raw.close).toHaveBeenCalledOnce();
    expect(holder.get().session).toBe(second.session);
  });

  it('is off outside dev or without the flag', async () => {
    const { wantsMockSession } = await import('./gameSession');
    expect(wantsMockSession('?v2=1')).toBe(false);
    expect(wantsMockSession('?mock=1')).toBe(import.meta.env.DEV);
  });
});

describe('match audio preload', () => {
  it('prepares the match scene once when matchmaking or an AI start begins', () => {
    const s = fakeSession();
    const prepare = vi.fn();
    const holder = new GameSessionHolder(() => s.session, services, prepare);
    holder.sync(session('a'));
    s.activity('searching');
    s.activity('searching');
    expect(prepare).toHaveBeenCalledOnce();
    s.activity('idle');
    s.activity('startingAI');
    expect(prepare).toHaveBeenCalledTimes(2);
    holder.sync(null);
    s.activity('searching');
    expect(prepare).toHaveBeenCalledTimes(2);
  });
});
