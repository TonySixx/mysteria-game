import { configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToasts } from '../../ui';
import { activationGuard } from '../../ui/components/activationGuard';
import { installFakes, resetFakes, SCENARIOS, setFailure } from '../profile/__fixtures__/fakes';
import CardBacksScreen from './CardBacksScreen';

// Whole screens over the fake with user-event: slow when the full suite runs in parallel.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

vi.mock('../../audio', () => ({
  audio: () => ({ play: vi.fn(), loadPack: () => Promise.resolve(), setScene: vi.fn() }),
}));

beforeEach(() => {
  document.documentElement.dataset.motion = 'reduce';
});
afterEach(() => {
  resetFakes();
  useToasts.getState().clear();
  delete document.documentElement.dataset.motion;
});

async function renderBacks() {
  render(<CardBacksScreen />);
  return screen.findByRole('group', { name: 'Card backs' });
}

/** The showcase panel is the region named after the selected back (`aria-labelledby="back-name"`). */
const showcase = () => (document.getElementById('back-name') as HTMLElement).closest('section') as HTMLElement;

describe('CardBacksScreen (PARITY 105)', () => {
  it('shows the nine backs in catalogue order with rarity and the equipped one in the showcase', async () => {
    installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    const tiles = within(grid).getAllByRole('button');
    expect(tiles.map((t) => t.getAttribute('aria-label')?.split(',')[0])).toEqual([
      'Sanctum Seal',
      'Moonstone Ward',
      'Frostglass Lattice',
      'Ember Sigil',
      'Ley-Line Conduit',
      'Astral Astrolabe',
      'Amethyst Eclipse',
      'Phoenix Pyre',
      'Crown of the Sanctum',
    ]);
    expect(tiles[3]).toHaveAccessibleName('Ember Sigil, common, equipped');
    expect(tiles[8]).toHaveAccessibleName('Crown of the Sanctum, legendary, locked');
    expect(screen.getByRole('heading', { level: 2, name: 'Ember Sigil' })).toBeInTheDocument();
    expect(within(showcase()).getByText('Equipped')).toBeInTheDocument();
    expect(screen.getByText('3 of 9 collected')).toBeInTheDocument();
  });

  it('equips an owned back', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Moonstone Ward/ }));
    await user.click(within(showcase()).getByRole('button', { name: 'Equip' }));
    await waitFor(() => expect(fake.world.equippedCardBackId).toBe(2));
    expect(await within(grid).findByRole('button', { name: 'Moonstone Ward, common, equipped' })).toBeInTheDocument();
  });

  it('buys a gold back after a confirmation that states the balance', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Frostglass Lattice/ }));
    expect(within(showcase()).getByText('Buy it for 600 gold.')).toBeInTheDocument();
    await user.click(within(showcase()).getByRole('button', { name: /Buy for 600/ }));
    const confirm = await screen.findByRole('dialog', { name: 'Buy Frostglass Lattice?' });
    expect(within(confirm).getByText('You will have 1,750 gold left.')).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Buy for 600 gold' }));
    expect(await screen.findByRole('dialog', { name: 'Yours!' })).toBeInTheDocument();
    expect(fake.world.gold).toBe(1750);
    expect(fake.world.cardBacks.find((b) => b.slug === 'frostglass-lattice')?.owned).toBe(true);
  });

  it('a repeated Enter on "Buy" opens the confirm but never buys (review H1)', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Frostglass Lattice/ }));
    within(showcase()).getByRole('button', { name: /Buy for 600/ }).focus();
    // The kit's activation guard (400 ms in the app, its own tests check the timing) is off in unit
    // tests unless armed. Armed long here, so a loaded test machine cannot outrun it.
    activationGuard.armMs = 10_000;
    try {
      await user.keyboard('{Enter}{Enter}{Enter}');
      const confirm = await screen.findByRole('dialog', { name: 'Buy Frostglass Lattice?' });
      // A purchase puts the focus on Cancel.
      expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fake.calls.filter((c) => c === 'cosmetics.buyCardBack')).toHaveLength(0);
      expect(fake.world.gold).toBe(2350);
    } finally {
      activationGuard.armMs = 0;
    }
  });

  it('on a short window a tile tap brings the actions into view (review M13)', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    // Phone in landscape: the showcase with Buy/Equip sits above the screen.
    const scrolled = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrolled });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: -120, bottom: -54, left: 0, right: 300, width: 300, height: 66, x: 0, y: -120, toJSON: () => ({}) });
    try {
      await user.click(within(grid).getByRole('button', { name: /^Frostglass Lattice/ }));
      await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
      expect(scrolled.mock.contexts[0]).toHaveAttribute('data-back-actions');
      expect(scrolled).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
    } finally {
      rect.mockRestore();
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('says how much gold is missing', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.newPlayer.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Moonstone Ward/ }));
    expect(await within(showcase()).findByText(/You need 300 more gold/)).toBeInTheDocument();
    // The price shows, but there is nothing to confirm (review L1).
    expect(within(showcase()).getByRole('button', { name: /Buy for 400/ })).toBeDisabled();
  });

  it('explains locked backs in plain words with progress, including the pack guarantee and the Hard AI milestone', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Ley-Line Conduit/ }));
    expect(within(showcase()).getByText('Claim the reward of a daily challenge 7 times.')).toBeInTheDocument();
    expect(within(showcase()).getByRole('progressbar', { name: 'Daily challenge rewards claimed' })).toHaveAttribute('aria-valuenow', '5');
    await user.click(within(grid).getByRole('button', { name: /^Phoenix Pyre/ }));
    expect(within(showcase()).getByText(/7,500 gold spent on packs/)).toBeInTheDocument();
    await user.click(within(grid).getByRole('button', { name: /^Crown of the Sanctum/ }));
    expect(within(showcase()).getByText(/Win 100 games against Hard AI opponents. It can never be bought./)).toBeInTheDocument();
    expect(within(showcase()).getByRole('progressbar', { name: 'Wins against Hard AI' })).toHaveAttribute('aria-valuenow', '37');
    expect(within(showcase()).queryByRole('button', { name: /Buy/ })).not.toBeInTheDocument();
  });

  it('moves through the grid with the arrow keys and inspects large', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.veteran.input);
    const grid = await renderBacks();
    within(grid).getByRole('button', { name: /^Ember Sigil/ }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('heading', { level: 2, name: 'Ley-Line Conduit' })).toBeInTheDocument();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('heading', { level: 2, name: 'Moonstone Ward' })).toBeInTheDocument();
    await user.click(within(showcase()).getByRole('button', { name: /^Inspect$/ }));
    expect(await screen.findByRole('dialog', { name: 'Moonstone Ward' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('in the release lock-down buying and equipping say when they open, never an error', async () => {
    const user = userEvent.setup();
    installFakes(SCENARIOS.locked.input);
    const grid = await renderBacks();
    await user.click(within(grid).getByRole('button', { name: /^Frostglass Lattice/ }));
    expect(within(showcase()).getByText('Buying card backs is available with the 2.0 release.')).toBeInTheDocument();
    expect(within(showcase()).queryByRole('button', { name: /Buy/ })).not.toBeInTheDocument();
    await user.click(within(grid).getByRole('button', { name: /^Moonstone Ward/ }));
    expect(within(showcase()).getByText('Equipping card backs is available with the 2.0 release.')).toBeInTheDocument();
    expect(within(showcase()).queryByRole('button', { name: 'Equip' })).not.toBeInTheDocument();
  });

  it('before the 2.0 backend it is a read-only preview of what is coming', async () => {
    installFakes(SCENARIOS.legacy.input);
    const grid = await renderBacks();
    expect(within(grid).getAllByRole('button')).toHaveLength(9);
    expect(screen.getByText(/Collecting card backs starts with Mysteria 2.0/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Sanctum Seal' })).toBeInTheDocument();
    expect(within(grid).getAllByText('Coming with 2.0')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /Buy|^Equip$/ })).not.toBeInTheDocument();
  });

  it('shows an error with a working retry', async () => {
    const user = userEvent.setup();
    const fake = installFakes(SCENARIOS.veteran.input, { fail: { 'cosmetics.getMyCardBacks': 'network' } });
    render(<CardBacksScreen />);
    expect(await screen.findByText("We couldn't load your card backs")).toBeInTheDocument();
    setFailure(fake, 'cosmetics.getMyCardBacks', null);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('group', { name: 'Card backs' })).toBeInTheDocument();
  });
});
