import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteTable, routeTable, setRouteTable, useLocation } from '../../app/router';
import { setServices } from '../../data';
import type { PlayerChallenge } from '../../data/types';
import { useSettings } from '../../settings/settingsStore';
import { useToasts } from '../../ui/components/toastStore';
import { setGameSessionOverride } from '../play/gameSession';
import { createFakePlaySession } from '../play/fakePlaySession';
import { markTutorialDone, tutorialStorageKey } from '../tutorial/progress';
import { createFakeServices, FAKE_USER_ID, fakeProfile, type FakeWorld } from './fakeServices';
import HomeScreen from './HomeScreen';
import { COMMUNITY_URL } from './nav';
import { useWelcomeNote } from './welcome';

function install(world: Partial<FakeWorld> = {}) {
  const fake = createFakeServices(world);
  setServices(fake.services, { cached: true });
  return fake;
}

const claimable = (id: number): PlayerChallenge => ({
  challenge: { id, name: `Challenge ${id}`, description: '', rewardGold: 50, conditionType: 'wins', conditionValue: 1, resetPeriod: 'daily' },
  progress: 1,
  completed: true,
  rewardClaimed: false,
  lastReset: null,
  resetsAt: null,
});

beforeEach(() => {
  markTutorialDone(FAKE_USER_ID);
});

afterEach(() => {
  setRouteTable(null);
  setServices(null);
  setGameSessionOverride(null);
  useWelcomeNote.getState().setNote(null);
  useSettings.getState().reset();
  useToasts.getState().clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('HomeScreen', () => {
  it('shows the six menu buttons of menu.png, gold and the avatar', async () => {
    install();
    render(<HomeScreen />);
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Play vs AI', 'Play Online', 'Deck Builder', 'Card Store', 'Profile', 'Leaderboard']);
    expect(await screen.findByRole('button', { name: /Gold: 1,250/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Account: Lumen, 1,000 rank points/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('shows big numbers and long names without breaking', async () => {
    install({ account: { profile: fakeProfile({ username: 'A_very_long_name_20c', rank: 12345 }), gold: 9_876_543, legal: null, created: false, usernameAdjusted: false } });
    render(<HomeScreen />);
    expect(await screen.findByRole('button', { name: /Gold: 9,876,543/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /A_very_long_name_20c, 12,345 rank points/ })).toBeInTheDocument();
  });

  it('offers a retry when the account cannot be loaded', async () => {
    const fake = install({ failures: { 'profile.getMyAccount': 'network' } });
    render(<HomeScreen />);
    expect(await screen.findByText('Your account could not be loaded.')).toBeInTheDocument();
    fake.world.failures = {};
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: /Gold: 1,250/ })).toBeInTheDocument();
  });

  it('shows how many challenge rewards wait to be claimed', async () => {
    install({ board: { active: [claimable(1), claimable(2), { ...claimable(3), completed: false }], available: [], canClaim: true } });
    render(<HomeScreen />);
    expect(await screen.findByRole('button', { name: 'Challenges: 2 rewards to claim' })).toBeInTheDocument();
  });

  it('opens a registered destination', () => {
    install();
    render(<HomeScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Deck Builder' }));
    expect(useLocation.getState().pathname).toBe('/decks');
  });

  it('explains a destination that is not available yet instead of failing', async () => {
    install();
    setRouteTable(new RouteTable(routeTable().all().filter((route) => route.id !== 'decks.list')));
    render(<HomeScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Deck Builder' }));
    await waitFor(() => expect(useToasts.getState().items.map((t) => t.message)).toContain('This part of Mysteria is not available yet.'));
  });

  it('toggles the sound setting', async () => {
    install();
    render(<HomeScreen />);
    const mute = screen.getByRole('button', { name: 'Mute sound' });
    expect(mute).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(mute);
    expect(useSettings.getState().muted).toBe(true);
    expect(screen.getByRole('button', { name: 'Mute sound' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens the community in a new tab without opener', () => {
    install();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<HomeScreen />);
    fireEvent.click(screen.getByRole('button', { name: /Community on Discord/ }));
    expect(open).toHaveBeenCalledWith(COMMUNITY_URL, '_blank', 'noopener,noreferrer');
  });

  it('logs out from the account menu', async () => {
    const fake = install();
    render(<HomeScreen />);
    const avatar = await screen.findByRole('button', { name: /Account: Lumen/ });
    fireEvent.click(avatar);
    expect(avatar).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(fake.calls).toContain('auth.signOut'));
  });

  it('closes the account menu with Escape and returns focus to the avatar', async () => {
    install();
    render(<HomeScreen />);
    const avatar = await screen.findByRole('button', { name: /Account: Lumen/ });
    fireEvent.click(avatar);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(avatar).toHaveAttribute('aria-expanded', 'false');
    expect(avatar).toHaveFocus();
  });

  it('asks before logging out during a game', async () => {
    const fake = install();
    const session = createFakePlaySession();
    session.setStatus({ connection: 'connected', activity: { kind: 'inGame', gameId: 'g1', isAIGame: false, attached: false, over: false } });
    setGameSessionOverride(session);
    render(<HomeScreen />);
    // The running-game prompt comes first; leave it.
    fireEvent.click(await screen.findByRole('button', { name: /close/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Account: Lumen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Log out during a game?' })).toBeInTheDocument();
    expect(fake.calls).not.toContain('auth.signOut');
  });

  it('shows the online count while connected (the shell shows connection problems)', async () => {
    install();
    const session = createFakePlaySession();
    session.setStatus({ connection: 'connected' });
    session.setPlayers([
      { userId: FAKE_USER_ID, username: 'Lumen', rank: 1000, status: 'online', isSelf: true },
      { userId: 'u2', username: 'Other', rank: 1100, status: 'searching', isSelf: false },
    ]);
    setGameSessionOverride(session);
    render(<HomeScreen />);
    expect(screen.getByRole('link', { name: '2 players online' })).toBeInTheDocument();
    act(() => session.setStatus({ connection: 'reconnecting', problem: 'serverUnavailable' }));
    expect(screen.queryByRole('link', { name: /players? online/ })).toBeNull();
  });
});

describe('HomeScreen welcome', () => {
  beforeEach(() => {
    localStorage.removeItem(tutorialStorageKey(FAKE_USER_ID));
  });

  it('welcomes a player on the first visit on this device and remembers it', async () => {
    install();
    const { unmount } = render(<HomeScreen />);
    expect(await screen.findByRole('dialog', { name: 'Welcome to Mysteria' })).toBeInTheDocument();
    expect(await screen.findByText(/Your Starter Deck is ready/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem(tutorialStorageKey(FAKE_USER_ID))).toBe('true');
    unmount();
    render(<HomeScreen />);
    await screen.findByRole('button', { name: /Gold/ });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('never shows the welcome over or instead of a game in progress (QA D1)', async () => {
    install();
    const session = createFakePlaySession();
    session.setStatus({ connection: 'connected', activity: { kind: 'inGame', gameId: 'g1', isAIGame: false, attached: false, over: false } });
    setGameSessionOverride(session);
    render(<HomeScreen />);
    expect(await screen.findByRole('dialog', { name: 'Game in progress' })).toBeInTheDocument();
    await screen.findByRole('button', { name: /Gold/ });
    expect(screen.queryByRole('dialog', { name: 'Welcome to Mysteria' })).toBeNull();
    // The game ends: now the first-visit welcome may come.
    act(() => session.setStatus({ activity: { kind: 'idle' } }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to Mysteria' })).toBeInTheDocument();
  });

  it('mentions a username the server had to change', async () => {
    install();
    useWelcomeNote.getState().setNote({ userId: FAKE_USER_ID, username: 'Lumen', usernameAdjusted: true, requested: 'Lumen!' });
    render(<HomeScreen />);
    expect(await screen.findByText(/was taken in the meantime/)).toBeInTheDocument();
  });
});
