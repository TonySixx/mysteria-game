import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTACT_EMAIL } from '../../legal';
import { installFakes, resetFakes, SCENARIOS, setFailure } from './__fixtures__/fakes';
import ProfileScreen from './ProfileScreen';

// Whole screens over the fake with user-event: slow when the full suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../audio', () => ({
  audio: () => ({ play: vi.fn(), loadPack: () => Promise.resolve(), setScene: vi.fn() }),
}));

afterEach(() => {
  resetFakes();
  window.history.replaceState(null, '', '/');
});

async function renderProfile() {
  render(<ProfileScreen />);
  return screen.findByRole('heading', { level: 2, name: /aurelia|nova|xx_archmagister|brannoc|seraphine/i });
}

describe('ProfileScreen (PARITY 90)', () => {
  it('shows name, hero, rank, record, win rate, gold and the equipped card back', async () => {
    installFakes(SCENARIOS.veteran.input);
    await renderProfile();
    expect(screen.getByRole('heading', { level: 2, name: 'Aurelia' })).toBeInTheDocument();
    expect(await screen.findByText('Fire Mage')).toBeInTheDocument();
    expect(screen.getByText('Magister')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Magister rank emblem' })).toBeInTheDocument();
    const stats = screen.getByLabelText('Statistics');
    expect(within(stats).getByText('412')).toBeInTheDocument();
    expect(within(stats).getByText('318')).toBeInTheDocument();
    expect(within(stats).getByText('739')).toBeInTheDocument();
    expect(within(stats).getByText('55.8%')).toBeInTheDocument();
    expect(await screen.findByText('2,350')).toBeInTheDocument();
    expect(screen.getByText('Ember Sigil')).toBeInTheDocument();
  });

  it('pages the match history with result, end reason, rank change, gold and why a game did not count', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderProfile();
    const list = await screen.findByRole('list', { name: 'Matches, page 1 of 16' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(within(list).getAllByText('Draw').length).toBeGreaterThan(0);
    expect(within(list).getByText(/Opponent surrendered/)).toBeInTheDocument();
    expect(within(list).getByText(/You disconnected/)).toBeInTheDocument();
    expect(within(list).getAllByText('Did not count')).toHaveLength(2);
    expect(within(list).getByText(/opponent left before turn 4/)).toBeInTheDocument();
    expect(within(list).getByText(/More than 5 rewarded games against the same player within 24 hours/)).toBeInTheDocument();
    expect(within(list).getByText(/More than 20 rewarded AI wins within 24 hours/)).toBeInTheDocument();
    expect(within(list).getByText(/You left before turn 4: it counts as a normal loss/)).toBeInTheDocument();
    expect(within(list).getAllByText('Hard AI').length).toBeGreaterThan(0);
    expect(within(list).getByText(/Unlocked Crown of the Sanctum/)).toBeInTheDocument();
    expect(within(list).getAllByText('+25').length).toBeGreaterThan(0);
    expect(within(list).getAllByText('−25').length).toBeGreaterThan(0);
    expect(screen.getByText('156 games')).toBeInTheDocument();

    // A game that did not count reads neutral, never VICTORY with "±0 pts" (review M1, L4).
    const rowOf = (text: RegExp) => within(list).getByText(text).closest('li') as HTMLElement;
    const left = rowOf(/opponent left before turn 4/);
    expect(within(left).getByText('Opponent left')).toBeInTheDocument();
    expect(within(left).queryByText('Victory')).not.toBeInTheDocument();
    expect(within(left).queryByText(/pts/)).not.toBeInTheDocument();
    expect(within(rowOf(/More than 5 rewarded games/)).queryByText(/pts/)).not.toBeInTheDocument();
    expect(within(rowOf(/Unlocked Crown of the Sanctum/)).queryByText(/pts/)).not.toBeInTheDocument();

    const newer = screen.getByRole('button', { name: /newer/i });
    expect(newer).toBeDisabled();
    await user.click(screen.getByRole('button', { name: /older/i }));
    expect(await screen.findByRole('list', { name: 'Matches, page 2 of 16' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /newer/i })).toBeEnabled();
  });

  it('keeps a full page of placeholder rows and the pager in place while a page loads (review M5)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input, { latency: { 'profile.getMatchHistory': 400 } });
    await renderProfile();
    await screen.findByRole('list', { name: 'Matches, page 1 of 16' });
    await user.click(screen.getByRole('button', { name: /older/i }));
    const history = screen.getByRole('region', { name: 'Match history' });
    const placeholders = history.querySelector('ul[aria-hidden="true"]') as HTMLElement;
    expect(placeholders.children).toHaveLength(10);
    expect(within(history).getByRole('button', { name: /older/i })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Matches, page 2 of 16' })).toBeInTheDocument();
  });

  it('a new player sees an empty history with a next step and no win rate yet', async () => {
    installFakes(SCENARIOS.newPlayer.input);
    await renderProfile();
    expect(await screen.findByText('No matches yet')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('after 10 more games')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose your hero' })).toBeInTheDocument();
    expect(screen.getByText('No hero chosen yet')).toBeInTheDocument();
  });

  it('shows the 1.x history without 2.0 fields', async () => {
    installFakes(SCENARIOS.legacy.input);
    await renderProfile();
    const list = await screen.findByRole('list', { name: /Matches, page 1/ });
    expect(within(list).queryByText('Draw')).not.toBeInTheDocument();
    expect(within(list).queryByText(/did not count|no rewards/i)).not.toBeInTheDocument();
    expect(within(list).queryByText(/pts/)).not.toBeInTheDocument();
  });

  it('keeps a 20-character name and very large numbers whole', async () => {
    installFakes(SCENARIOS.longNames.input);
    await renderProfile();
    expect(screen.getByRole('heading', { level: 2, name: 'Xx_Archmagister_99xX' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Statistics')).getByText('1,234,567')).toBeInTheDocument();
    expect(await screen.findByText('9,876,543')).toBeInTheDocument();
  });

  it('shows a loading skeleton, then an error with a working retry', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'profile.getMyProfile': 'network' } });
    render(<ProfileScreen />);
    expect(screen.getByLabelText('Loading profile')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByText("We couldn't load your profile")).toBeInTheDocument();
    setFailure(fake, 'profile.getMyProfile', null);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Aurelia' })).toBeInTheDocument();
  });

  it('shows a history error inside the panel with a retry', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'profile.getMatchHistory': 'server' } });
    await renderProfile();
    const history = screen.getByRole('region', { name: 'Match history' });
    expect(await within(history).findByRole('alert')).toHaveTextContent(/went wrong on our side/i);
    setFailure(fake, 'profile.getMatchHistory', null);
    await user.click(within(history).getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('list', { name: /Matches, page 1/ })).toBeInTheDocument();
  });

  it('renames with live rule and availability checks, then shows the new name', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    await renderProfile();
    await user.click(screen.getByRole('button', { name: 'Change name' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change name' });
    const input = within(dialog).getByLabelText('New name');
    const save = within(dialog).getByRole('button', { name: 'Save name' });
    expect(save).toBeDisabled();
    // The one-rename-per-30-days rule is stated before saving (review M3).
    expect(input).toHaveAccessibleDescription(/You can change it once every 30 days\./);

    await user.clear(input);
    await user.type(input, 'ab');
    expect(within(dialog).getByText('Username must be at least 3 characters long.')).toBeInTheDocument();
    expect(save).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'admin');
    expect(within(dialog).getByText(/reserved/)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'Starweaver');
    expect(await within(dialog).findByText('Username already taken.')).toBeInTheDocument();
    expect(save).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'Moonfire_Aurelia');
    expect(await within(dialog).findByText(/Moonfire_Aurelia is free/)).toBeInTheDocument();
    await user.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fake.calls).toContain('profile.setUsername');
    expect(await screen.findByRole('heading', { level: 2, name: 'Moonfire_Aurelia' })).toBeInTheDocument();
  });

  it('explains when the server refuses a rename (1.x backend)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.legacy.input);
    await renderProfile();
    await user.click(screen.getByRole('button', { name: 'Change name' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change name' });
    const input = within(dialog).getByLabelText('New name');
    await user.clear(input);
    await user.type(input, 'Lumen{Enter}');
    expect(await within(dialog).findByText('Changing your username is not available yet.')).toBeInTheDocument();
  });

  it('explains account deletion and offers the operator e-mail from the legal module', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderProfile();
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete account' });
    expect(within(dialog).getByText(new RegExp(CONTACT_EMAIL.replace('.', '\\.')))).toBeInTheDocument();
    expect(within(dialog).getByText(/permanent/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Write the e-mail' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens the hero picker from the portrait (PARITY 91)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderProfile();
    await user.click(await screen.findByRole('button', { name: /Hero: Fire Mage. Change hero/ }));
    expect(window.location.pathname).toBe('/profile/heroes');
  });
});
