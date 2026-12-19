import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useToasts } from '../../ui';
import { installFakes, resetFakes, SCENARIOS, setFailure } from './__fixtures__/fakes';
import HeroesScreen from './HeroesScreen';

const play = vi.hoisted(() => vi.fn());
// Whole screens over the fake with user-event: slow when the full suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../audio', () => ({
  audio: () => ({ play, loadPack: () => Promise.resolve(), setScene: vi.fn() }),
}));

afterEach(() => {
  resetFakes();
  useToasts.getState().clear();
  play.mockClear();
  window.history.replaceState(null, '', '/');
});

async function renderHeroes() {
  render(<HeroesScreen />);
  await screen.findByRole('radiogroup', { name: 'Heroes' });
}

const spotlightName = () => screen.getByRole('heading', { level: 2 }).textContent;

describe('HeroesScreen (PARITY 91, 92)', () => {
  it('shows the six heroes and the current one with quote, power name, cost and description', async () => {
    installFakes(SCENARIOS.veteran.input);
    await renderHeroes();
    const radios = within(screen.getByRole('radiogroup', { name: 'Heroes' })).getAllByRole('radio');
    expect(radios).toHaveLength(6);
    expect(screen.getByRole('radio', { name: 'Fire Mage, your hero' })).toHaveAttribute('aria-checked', 'true');
    expect(spotlightName()).toBe('Fire Mage');
    expect(screen.getByText('Knowledge is power, and I have plenty of both.')).toBeInTheDocument();
    expect(screen.getByText('Fireblast')).toBeInTheDocument();
    expect(screen.getByText('Deal 2 damage to enemy hero')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Mana cost 2' })).toBeInTheDocument();
    expect(screen.getByText('Your hero')).toBeInTheDocument();
  });

  it('browses with ←/→ (wrapping) and chooses with Enter', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    await renderHeroes();
    await user.keyboard('{ArrowLeft}');
    expect(spotlightName()).toBe('Frost Mage');
    expect(screen.getByText("Winter is coming... and it's going to freeze your board!")).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(spotlightName()).toBe('Priest');
    expect(screen.getByText('Lesser Heal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose Priest' })).toBeInTheDocument();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(fake.world.profile.heroId).toBe(2));
    expect(await screen.findByText('Priest is now your hero.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Priest, your hero' })).toBeInTheDocument();
    await waitFor(() => expect(play).toHaveBeenCalledWith('voice.intro.priest'));
  });

  it('previews on click and saves with the choose button', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    await renderHeroes();
    await user.click(screen.getByRole('radio', { name: 'Defender' }));
    expect(spotlightName()).toBe('Defender');
    expect(fake.world.profile.heroId).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Choose Defender' }));
    await waitFor(() => expect(fake.world.profile.heroId).toBe(4));
    expect(await screen.findByText('Your hero')).toBeInTheDocument();
  });

  it('a double-click on "Choose" chooses once and stays on the picker (review M2)', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    window.history.replaceState(null, '', '/profile/heroes');
    await renderHeroes();
    await user.click(screen.getByRole('radio', { name: 'Defender' }));
    await user.dblClick(screen.getByRole('button', { name: 'Choose Defender' }));
    await waitFor(() => expect(fake.world.profile.heroId).toBe(4));
    expect(screen.getByRole('button', { name: 'Chosen' })).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/profile/heroes');
    expect(fake.calls.filter((c) => c === 'profile.setHero')).toHaveLength(1);
  });

  it('while a choice saves, choosing another hero is visibly unavailable (review L2)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input, { latency: { 'profile.setHero': 400 } });
    await renderHeroes();
    await user.click(screen.getByRole('radio', { name: 'Defender' }));
    await user.click(screen.getByRole('button', { name: 'Choose Defender' }));
    await user.click(screen.getByRole('radio', { name: 'Priest' }));
    expect(screen.getByRole('button', { name: 'Choose Priest' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose Priest' })).toBeEnabled());
  });

  it('Esc goes back to the profile', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    await renderHeroes();
    await user.keyboard('{Escape}');
    expect(window.location.pathname).toBe('/profile');
  });

  it('a player without a hero starts on the first hero', async () => {
    installFakes(SCENARIOS.newPlayer.input);
    await renderHeroes();
    expect(spotlightName()).toBe('Fire Mage');
    expect(screen.getByRole('button', { name: 'Choose Fire Mage' })).toBeInTheDocument();
    expect(screen.queryByText('Your hero')).not.toBeInTheDocument();
  });

  it('keeps the old hero and says so when saving fails', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'profile.setHero': 'network' } });
    await renderHeroes();
    await user.keyboard('{ArrowRight}{Enter}');
    await waitFor(() => expect(useToasts.getState().items.map((t) => t.message).join(' ')).toMatch(/connection/i));
    expect(fake.world.profile.heroId).toBe(1);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Fire Mage, your hero' })).toBeInTheDocument());
  });

  it('shows an error with retry when the heroes cannot load', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'catalog.getHeroes': 'network' } });
    render(<HeroesScreen />);
    expect(screen.getByLabelText('Loading heroes')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByText("We couldn't load the heroes")).toBeInTheDocument();
    setFailure(fake, 'catalog.getHeroes', null);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('radiogroup', { name: 'Heroes' })).toBeInTheDocument();
  });
});
