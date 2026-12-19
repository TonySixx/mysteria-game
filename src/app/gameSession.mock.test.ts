import { afterEach, describe, expect, it, vi } from 'vitest';

const real = vi.fn(() => ({ close: vi.fn(), onGameStart: () => () => undefined, status$: { get: () => null, subscribe: () => () => undefined } }));
const mock = vi.fn(() => ({ close: vi.fn(), onGameStart: () => () => undefined, status$: { get: () => null, subscribe: () => () => undefined } }));

vi.mock('../net/session', () => ({ createGameSession: real }));
vi.mock('./mockGameSession', () => ({ mockGameSessionFactory: mock }));
vi.mock('../data', () => ({
  getServices: () => ({ auth: {}, profile: { getMyProfile: () => Promise.resolve({ username: 'x' }) } }),
  getSessionStore: () => ({ get: () => ({ ready: true, session: { userId: 'u1' } }), subscribe: () => () => undefined }),
}));

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('?mock=1', () => {
  it('never opens a real session, not even before the mock factory has loaded', async () => {
    window.history.replaceState(null, '', '/?v2=1&mock=1');
    const { startGameSessionSync, getGameSession } = await import('./gameSession');
    const stop = startGameSessionSync();
    expect(real).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(mock).toHaveBeenCalledOnce());
    expect(real).not.toHaveBeenCalled();
    expect(getGameSession()).not.toBeNull();
    stop();
  });
});
