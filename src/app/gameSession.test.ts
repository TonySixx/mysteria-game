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
    attemptReconnect: vi.fn(() => Promise.resolve(null)),
    onGameStart: vi.fn((l: GameStartListener) => {
      listener = l;
      return () => {
        listener = null;
      };
    }),
  };
  const fire = (gameId: string, reason: 'ai' | 'reconnect' = 'ai', over = false) => {
    const connection = { close: vi.fn() };
    listener?.(connection as never, { gameId, result: over ? { winner: 'opponent', reason: 'disconnect' } : null } as never, { gameId, isAIGame: reason === 'ai' ? true : null, reason });
    return connection;
  };
  const emit = (status: Partial<SessionStatus>) => {
    for (const l of statusListeners) l({ connection: 'connected', activity: { kind: 'idle' }, problem: null, attempts: 0, userId: 'a', ...status });
  };
  const activity = (kind: 'idle' | 'searching' | 'startingAI' | 'inGame') => {
    const a =
      kind === 'idle'
        ? { kind }
        : kind === 'searching'
          ? { kind, since: 0 }
          : kind === 'inGame'
            ? { kind, gameId: 'g1', isAIGame: null, attached: true, over: false }
            : { kind, difficulty: 'easy' as const, since: 0 };
    emit({ activity: a as SessionStatus['activity'] });
  };
  return { session: session as unknown as GameSession, raw: session, fire, activity, emit };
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

describe('a game in progress when the app opens (QA D1)', () => {
  const open = () => {
    const s = fakeSession();
    const holder = new GameSessionHolder(() => s.session, services);
    holder.sync(session('a'));
    return { s, holder };
  };
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it('asks the server once after connecting and reports the check as done', async () => {
    const { s, holder } = open();
    expect(holder.get().gameChecked).toBe(false);
    s.emit({ connection: 'connecting' });
    expect(s.raw.attemptReconnect).not.toHaveBeenCalled();
    s.emit({});
    s.emit({});
    await flush();
    expect(s.raw.attemptReconnect).toHaveBeenCalledOnce();
    expect(holder.get().gameChecked).toBe(true);
    expect(holder.get().rejoin).toBeNull();
  });

  it('does not wait for an answer that cannot come (closed, server unavailable)', () => {
    const a = open();
    a.s.emit({ connection: 'closed', problem: 'versionRejected' });
    expect(a.holder.get().gameChecked).toBe(true);
    const b = open();
    b.s.emit({ connection: 'reconnecting', problem: 'serverUnavailable' });
    expect(b.holder.get().gameChecked).toBe(true);
    expect(b.s.raw.attemptReconnect).not.toHaveBeenCalled();
  });

  it('signals a rejoin when the server returns the account to a game nobody asked for', () => {
    const { s, holder } = open();
    const seen = vi.fn();
    holder.subscribe(seen);
    s.activity('inGame');
    s.fire('g7', 'reconnect');
    expect(holder.get().rejoin).toEqual({ gameId: 'g7', over: false });
    expect(holder.get().gameChecked).toBe(true);
    expect(seen).toHaveBeenCalled();
    // The match screen still claims the very same start: no second connection.
    expect(holder.takeStartedGame()?.info.gameId).toBe('g7');
    holder.clearRejoin();
    expect(holder.get().rejoin).toBeNull();
  });

  it('marks a game that already ended, and lets go of its start on request', () => {
    const { s, holder } = open();
    const conn = s.fire('g8', 'reconnect', true);
    expect(holder.get().rejoin).toEqual({ gameId: 'g8', over: true });
    holder.discardStartedGame('other');
    expect(conn.close).not.toHaveBeenCalled();
    holder.discardStartedGame('g8');
    expect(conn.close).toHaveBeenCalledOnce();
    expect(holder.takeStartedGame()).toBeNull();
  });

  it('leaves a start that answers a running search or AI start to that screen', () => {
    const { s, holder } = open();
    s.activity('startingAI');
    s.activity('inGame');
    s.fire('g9', 'reconnect');
    expect(holder.get().rejoin).toBeNull();
    expect(holder.takeStartedGame()?.info.gameId).toBe('g9');
  });

  it('forgets the signal on sign-out', () => {
    const { s, holder } = open();
    s.fire('g1', 'reconnect');
    holder.sync(null);
    expect(holder.get()).toMatchObject({ session: null, rejoin: null, gameChecked: true });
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
