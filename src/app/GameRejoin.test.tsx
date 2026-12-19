import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useToasts } from '../ui/components/toastStore';
import type { RejoinSignal } from './gameSession';

const store = vi.hoisted(() => {
  let rejoin: RejoinSignal | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => rejoin,
    set(next: RejoinSignal | null) {
      rejoin = next;
      for (const l of [...listeners]) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
});
const discard = vi.hoisted(() => vi.fn());
const navigate = vi.hoisted(() => vi.fn());

vi.mock('./gameSession', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useRejoinSignal: () => useSyncExternalStore(store.subscribe, store.get),
    clearRejoin: () => store.set(null),
    discardStartedGame: discard,
  };
});
vi.mock('./router', () => ({ navigate }));

const { GameRejoin, GAME_GONE_TEXT, MATCH_ROUTE, REJOINING_LABEL } = await import('./GameRejoin');

afterEach(() => {
  act(() => store.set(null));
  navigate.mockReset();
  discard.mockReset();
  useToasts.getState().clear();
});

describe('GameRejoin (QA D1: reopening the app during a running game)', () => {
  it('takes the player from any menu screen straight into the running game', () => {
    const { rerender } = render(<GameRejoin routeId="store" sceneSettled={false} />);
    expect(navigate).not.toHaveBeenCalled();
    act(() => store.set({ gameId: 'g1', over: false }));
    expect(screen.getByText(REJOINING_LABEL)).toBeInTheDocument();
    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(MATCH_ROUTE, undefined, { force: true });
    // On the match route the arena loader carries the label until the scene is up.
    rerender(<GameRejoin routeId={MATCH_ROUTE} sceneSettled={false} />);
    expect(screen.queryByText(REJOINING_LABEL)).toBeNull();
    expect(store.get()).not.toBeNull();
    rerender(<GameRejoin routeId={MATCH_ROUTE} sceneSettled />);
    expect(store.get()).toBeNull();
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('does nothing extra after a reload inside the match (the match screen rejoins itself)', () => {
    render(<GameRejoin routeId={MATCH_ROUTE} sceneSettled={false} />);
    act(() => store.set({ gameId: 'g2', over: false }));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('stops when the match screen found nothing and went back to the menu', () => {
    const { rerender } = render(<GameRejoin routeId="menu.home" sceneSettled={false} />);
    act(() => store.set({ gameId: 'g3', over: false }));
    rerender(<GameRejoin routeId={MATCH_ROUTE} sceneSettled={false} />);
    rerender(<GameRejoin routeId="menu.home" sceneSettled={false} />);
    expect(store.get()).toBeNull();
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('tells the player when the game ended while they were away, without opening it', () => {
    render(<GameRejoin routeId="menu.home" sceneSettled={false} />);
    act(() => store.set({ gameId: 'g4', over: true }));
    expect(navigate).not.toHaveBeenCalled();
    expect(discard).toHaveBeenCalledWith('g4');
    expect(useToasts.getState().items.map((t) => t.message)).toEqual([GAME_GONE_TEXT]);
    expect(store.get()).toBeNull();
    expect(screen.queryByText(REJOINING_LABEL)).toBeNull();
  });
});
