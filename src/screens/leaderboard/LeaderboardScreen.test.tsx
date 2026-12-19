import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFakes, resetFakes, SCENARIOS, setFailure } from '../profile/__fixtures__/fakes';
import LeaderboardScreen from './LeaderboardScreen';

// Whole screens over the fake with user-event: slow when the full suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../audio', () => ({
  audio: () => ({ play: vi.fn(), loadPack: () => Promise.resolve(), setScene: vi.fn() }),
}));

afterEach(() => resetFakes());

const rowsOf = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);

async function renderBoard(query = '') {
  render(<LeaderboardScreen params={{}} query={new URLSearchParams(query)} />);
  return screen.findByRole('table', { name: /Top players by/ });
}

describe('LeaderboardScreen (PARITY 93)', () => {
  it('lists the top 100 with server positions, medals, a podium, total players and the min-games note', async () => {
    installFakes(SCENARIOS.veteran.input);
    const table = await renderBoard();
    await within(table).findAllByRole('img', { name: /medal/ });
    const rows = rowsOf(table);
    expect(rows).toHaveLength(100);
    expect(within(rows[0]).getByRole('img', { name: 'Gold medal, place 1' })).toBeInTheDocument();
    expect(within(rows[1]).getByRole('img', { name: 'Silver medal, place 2' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('img', { name: 'Bronze medal, place 3' })).toBeInTheDocument();
    expect(within(rows[3]).getByText('4')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Top three' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('241 players')).toBeInTheDocument();
    expect(screen.getByText('Win rate is shown from 10 games.')).toBeInTheDocument();
  });

  it('highlights the own row inside the top 100', async () => {
    installFakes(SCENARIOS.veteran.input);
    const table = await renderBoard();
    const me = await within(table).findByText('Aurelia');
    const row = me.closest('[role="row"]') as HTMLElement;
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(within(row).getByText('You')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Your place')).getByText(/^#\d+$/)).toBeInTheDocument();
  });

  it('pins the own row with its server position when outside the top 100', async () => {
    installFakes(SCENARIOS.newPlayer.input);
    await renderBoard();
    const pinned = await screen.findByRole('rowgroup', { name: 'Your place' });
    const row = within(pinned).getByRole('row');
    expect(within(row).getByText('Nova')).toBeInTheDocument();
    const position = Number(within(row).getAllByRole('cell')[0].textContent?.replace(/\D/g, ''));
    expect(position).toBeGreaterThan(100);
  });

  it('on the 1.x backend (no own position) says the player is outside the top 100', async () => {
    installFakes({ ...SCENARIOS.legacy.input, rank: 0, wins: 0, losses: 40 });
    await renderBoard();
    expect(await screen.findByText("You're not in the top 100 yet. Keep playing!")).toBeInTheDocument();
    expect(screen.queryByRole('rowgroup', { name: 'Your place' })).not.toBeInTheDocument();
  });

  it('sorts by tabs and by column headers, toggling the direction', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderBoard();
    await user.click(screen.getByRole('tab', { name: 'Wins' }));
    const byWins = await screen.findByRole('table', { name: 'Top players by wins' });
    expect(within(byWins).getByRole('columnheader', { name: /wins/i })).toHaveAttribute('aria-sort', 'descending');

    await user.click(within(byWins).getByRole('button', { name: /losses/i }));
    const byLosses = await screen.findByRole('table', { name: 'Top players by losses' });
    expect(within(byLosses).getByRole('columnheader', { name: /losses/i })).toHaveAttribute('aria-sort', 'descending');
    expect(screen.queryByRole('list', { name: 'Top three' })).not.toBeInTheDocument();

    await user.click(within(byLosses).getByRole('button', { name: /losses/i }));
    expect(within(byLosses).getByRole('columnheader', { name: /losses/i })).toHaveAttribute('aria-sort', 'ascending');

  });

  it('gives medals, podium and places only to points, wins or win rate, best first (review H2)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    const table = await renderBoard();
    await within(table).findAllByRole('img', { name: /medal/ });

    const noPlaces = (t: HTMLElement) => {
      expect(within(t).queryAllByRole('img', { name: /medal/ })).toHaveLength(0);
      expect(screen.queryByRole('list', { name: 'Top three' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Champions' })).not.toBeInTheDocument();
      // No invented 1, 2, 3…: every place cell is a dash.
      for (const row of rowsOf(t)) expect(within(row).getAllByRole('cell')[0]).toHaveTextContent(/^—$/);
    };

    // Lowest points first.
    await user.click(screen.getByRole('button', { name: /show lowest first/ }));
    const asc = await screen.findByRole('table', { name: 'Top players by rank points' });
    await within(asc).findAllByText('—');
    noPlaces(asc);

    // Most losses, and names A→Z.
    await user.click(within(asc).getByRole('button', { name: /losses/i }));
    const byLosses = await screen.findByRole('table', { name: 'Top players by losses' });
    await waitFor(() => expect(rowsOf(byLosses).length).toBeGreaterThan(3));
    noPlaces(byLosses);
    await user.click(within(byLosses).getByRole('button', { name: /player/i }));
    const byName = await screen.findByRole('table', { name: 'Top players by name' });
    await waitFor(() => expect(rowsOf(byName).length).toBeGreaterThan(3));
    noPlaces(byName);

    // Back to wins, best first: medals return.
    await user.click(screen.getByRole('tab', { name: 'Wins' }));
    const byWins = await screen.findByRole('table', { name: 'Top players by wins' });
    expect(await within(byWins).findByRole('img', { name: 'Gold medal, place 1' })).toBeInTheDocument();
  });

  it('keeps the champions column while another ranked view loads (review M4)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderBoard();
    await screen.findByRole('list', { name: 'Top three' });
    await user.click(screen.getByRole('tab', { name: 'Wins' }));
    // Straight after the switch the new view has no data yet; the hall stays.
    expect(screen.getByRole('region', { name: 'Champions' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Top three' })).toBeInTheDocument();
  });

  it('opens only real views from ?sort= (review L7)', async () => {
    installFakes(SCENARIOS.veteran.input);
    expect(await renderBoard('sort=constructor')).toHaveAccessibleName('Top players by rank points');
  });

  it('a sparse win-rate board shows the way in with the own games n/10', async () => {
    installFakes(SCENARIOS.sparse.input);
    const table = await renderBoard('sort=winRate');
    await within(table).findAllByRole('img', { name: /medal/ });
    expect(rowsOf(table).filter((r) => within(r).queryAllByRole('cell').length > 1)).toHaveLength(6);
    expect(screen.getByText('Play 10 games to enter the win-rate ranking')).toBeInTheDocument();
    expect(screen.getAllByText('4 / 10').length).toBeGreaterThan(0);
    expect(screen.getByText('6 more games and you are in.')).toBeInTheDocument();
    expect(screen.getByText('158 players')).toBeInTheDocument();
  });

  it('shows an error with a working retry', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'leaderboard.getLeaderboard': 'network' } });
    render(<LeaderboardScreen params={{}} query={new URLSearchParams()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/connection/i);
    setFailure(fake, 'leaderboard.getLeaderboard', null);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('241 players')).toBeInTheDocument();
  });
});
