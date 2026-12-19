import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakes, resetFakes, SCENARIOS, setFailure } from '../profile/__fixtures__/fakes';
import ChallengesScreen from './ChallengesScreen';

const play = vi.hoisted(() => vi.fn());
// Whole screens over the fake with user-event: slow when the full suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../audio', () => ({
  audio: () => ({ play, loadPack: () => Promise.resolve(), setScene: vi.fn() }),
}));

beforeEach(() => {
  // Gold counts up instantly and no coins fly (reduced motion).
  document.documentElement.dataset.motion = 'reduce';
});
afterEach(() => {
  resetFakes();
  play.mockClear();
  delete document.documentElement.dataset.motion;
});

function card(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 3, name }).closest('li') as HTMLElement;
}

describe('ChallengesScreen (PARITY 104)', () => {
  it('shows active challenges with progress, reward and timers, and the ones to accept', async () => {
    installFakes(SCENARIOS.veteran.input);
    render(<ChallengesScreen />);
    const active = await screen.findByRole('region', { name: 'Your challenges' });
    expect(await within(active).findByRole('heading', { name: 'Daily Player' })).toBeInTheDocument();
    expect(within(card('Daily Player')).getByRole('progressbar', { name: 'Daily Player progress' })).toHaveAttribute('aria-valuenow', '5');
    expect(within(card('Daily Player')).getByText(/Resets in|Resetting/)).toBeInTheDocument();
    expect(within(card('Win Streak')).getByText('No time limit')).toBeInTheDocument();
    expect(within(card('Weekly Champion')).getByRole('button', { name: 'In progress' })).toBeDisabled();
    expect(screen.getByText('1 reward ready')).toBeInTheDocument();
    const available = screen.getByRole('region', { name: 'Available' });
    expect(within(available).getByRole('heading', { name: 'Victory Marathon' })).toBeInTheDocument();
    expect(within(available).getAllByRole('button', { name: 'Accept' }).length).toBeGreaterThan(0);
  });

  it('claims a reward: gold from the server balance, claimed state, sound and announcement', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    render(<ChallengesScreen />);
    await screen.findByRole('heading', { level: 3, name: 'Daily Player' });
    expect(await screen.findByText('2,350')).toBeInTheDocument();
    await user.click(within(card('Daily Player')).getByRole('button', { name: 'Claim reward' }));
    await waitFor(() => expect(fake.world.gold).toBe(2450));
    expect(await screen.findByText('2,450')).toBeInTheDocument();
    expect(await within(card('Daily Player')).findByText('Claimed')).toBeInTheDocument();
    expect(screen.getByText('Daily Player: 100 gold claimed.')).toBeInTheDocument();
    expect(play).toHaveBeenCalledWith('meta.challenge');
  });

  it('a claim that unlocks a card back opens the unlock moment with equip', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.rich.input);
    render(<ChallengesScreen />);
    await screen.findByRole('heading', { level: 3, name: 'Daily Player' });
    const rewards = await screen.findByRole('region', { name: 'Card back rewards' });
    expect(within(rewards).getByText('6 / 7')).toBeInTheDocument();
    await user.click(within(card('Daily Player')).getByRole('button', { name: 'Claim reward' }));
    const dialog = await screen.findByRole('dialog', { name: 'Card back unlocked!' });
    expect(within(dialog).getByText('Ley-Line Conduit')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Equip now' }));
    await waitFor(() => expect(fake.world.equippedCardBackId).toBe(5));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(rewards).findByText('Unlocked')).toBeInTheDocument();
  });

  it('accepts a challenge', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    render(<ChallengesScreen />);
    const available = await screen.findByRole('region', { name: 'Available' });
    const marathon = (await within(available).findByRole('heading', { name: 'Victory Marathon' })).closest('li') as HTMLElement;
    await user.click(within(marathon).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(fake.world.mine.some((m) => m.challenge.id === 6)).toBe(true));
    const active = screen.getByRole('region', { name: 'Your challenges' });
    expect(await within(active).findByRole('heading', { name: 'Victory Marathon' })).toBeInTheDocument();
  });

  it('a new player sees an empty active list with what to do', async () => {
    installFakes(SCENARIOS.newPlayer.input);
    render(<ChallengesScreen />);
    expect(await screen.findByText('No active challenges')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Available' })).getAllByRole('button', { name: 'Accept' })).toHaveLength(5);
  });

  it('on the 1.x backend there is no card-back progress', async () => {
    installFakes(SCENARIOS.legacy.input);
    render(<ChallengesScreen />);
    await screen.findByRole('heading', { level: 3, name: 'Daily Player' });
    expect(screen.queryByRole('region', { name: 'Card back rewards' })).not.toBeInTheDocument();
  });

  it('reads a late reset again after 2 s, 5 s and 15 s, then offers Refresh (review M6)', async () => {
    const fake = installFakes(SCENARIOS.veteran.input);
    const daily = fake.world.mine.find((m) => m.challenge.name === 'Daily Player');
    // The client clock is past the reset, the (fake) server has not reset yet.
    vi.useFakeTimers({ now: Date.parse(daily?.resetsAt ?? '') + 1000, shouldAdvanceTime: true });
    try {
      render(<ChallengesScreen />);
      await screen.findByRole('heading', { name: 'Daily Player' });
      const reads = () => fake.calls.filter((c) => c === 'challenges.getBoard').length;
      const first = reads();
      expect(within(card('Daily Player')).getByText(/Resetting…/)).toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(2000);
      expect(reads()).toBe(first + 1);
      await vi.advanceTimersByTimeAsync(5000);
      expect(reads()).toBe(first + 2);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(reads()).toBe(first + 3);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads()).toBe(first + 3);
      expect(within(card('Daily Player')).getByText(/Reset is late/)).toBeInTheDocument();
      fireEvent.click(within(card('Daily Player')).getByRole('button', { name: 'Refresh' }));
      await vi.advanceTimersByTimeAsync(0);
      expect(reads()).toBe(first + 4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows an error with a working retry', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'challenges.getBoard': 'network' } });
    render(<ChallengesScreen />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/connection/i);
    setFailure(fake, 'challenges.getBoard', null);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('heading', { level: 3, name: 'Daily Player' })).toBeInTheDocument();
  });
});
