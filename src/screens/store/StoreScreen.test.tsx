import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setServices } from '../../data';
import { navigate, useLocation } from '../../app/router';
import { useToasts } from '../../ui/components/toastStore';
import { currentPack, OPENING_STORAGE_KEY, useOpeningSession } from '../packs/openingSession';
import { installFakeStore, type FakeStoreOptions } from './__fixtures__/fakeStore';
import { resetPurchaseLock } from './purchase';
import StoreScreen from './StoreScreen';

function mount(options: FakeStoreOptions = {}) {
  const store = installFakeStore(options);
  const view = render(<StoreScreen />);
  return { store, view };
}

const offer = async (name: string) => {
  const heading = await screen.findByRole('heading', { name });
  return heading.closest('article') as HTMLElement;
};

async function openConfirm(name: string) {
  const article = await offer(name);
  const buy = within(article).getByRole('button', { name: /buy/i });
  await waitFor(() => expect(buy).toBeEnabled());
  fireEvent.click(buy);
  return screen.findByRole('dialog');
}

describe('StoreScreen (fake services)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    useOpeningSession.setState({ record: null });
    useToasts.getState().clear();
    navigate('/store', undefined, { replace: true });
  });
  afterEach(() => {
    resetPurchaseLock();
    setServices(null);
  });

  it('shows both packs with price, contents & odds and the gold counter', async () => {
    mount({ gold: 450 });
    const basic = await offer('Basic Pack');
    expect(within(basic).getByText('100')).toBeInTheDocument();
    expect(within(basic).getByText('Contents & odds')).toBeInTheDocument();
    expect(within(basic).getByText('3 cards')).toBeInTheDocument();
    expect(await screen.findByText('450')).toBeInTheDocument();
    expect(within(await offer('Premium Pack')).getByText('300')).toBeInTheDocument();
  });

  it('shows the real odds from the data layer (card_packs.rarity_distribution)', async () => {
    mount({ gold: 450 });
    const basic = await offer('Basic Pack');
    fireEvent.click(within(basic).getByText('Contents & odds'));
    expect(within(basic).getByText('60 %')).toBeInTheDocument();
    expect(within(basic).getByText('3 %')).toBeInTheDocument();
    expect(within(basic).queryByText(/not published/)).toBeNull();
  });

  it('a double click on Pay buys exactly one pack and goes to the opening (B27)', async () => {
    const { store } = mount({ gold: 1000, latency: 30 });
    const dialog = await openConfirm('Basic Pack');
    const pay = within(dialog).getByRole('button', { name: 'Pay 100 gold' });
    fireEvent.click(pay);
    fireEvent.click(pay);
    fireEvent.click(pay);
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/packs/open'));
    expect(store.attempts()).toBe(1);
    expect(store.purchases()).toBe(1);
    expect(store.gold()).toBe(900);
    const pack = currentPack(useOpeningSession.getState().record);
    expect(pack?.cards.map((c) => c.name)).toEqual(['Frost Giant', 'Sacred Dragon', 'Arcane Wisp']);
    expect(pack?.goldBalance).toBe(900);
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).not.toBeNull();
  });

  it('insufficient gold: the buy button says so and offers a way to earn', async () => {
    const { store } = mount({ gold: 120 });
    const premium = await offer('Premium Pack');
    await waitFor(() => expect(within(premium).getByRole('button', { name: 'Buy & open' })).toBeDisabled());
    expect(within(premium).getByText(/You need 180 more gold/)).toBeInTheDocument();
    // basic is affordable once, not five times
    const basic = await offer('Basic Pack');
    fireEvent.click(within(basic).getByRole('radio', { name: '×5' }));
    expect(within(basic).getByRole('button', { name: 'Buy 5 & open' })).toBeDisabled();
    expect(within(basic).getByText(/You need 380 more gold/)).toBeInTheDocument();
    expect(store.attempts()).toBe(0);
  });

  it('a refusal from the server (gold spent elsewhere) is shown and nothing opens', async () => {
    const { store } = mount({ gold: 1000 });
    const dialog = await openConfirm('Basic Pack');
    // another tab spends the gold between the screen loading and the click
    act(() => {
      store.fake.on({ 'rpc:buy_pack': () => ({ error: { code: 'P0001', message: 'not_enough_gold' } }) });
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 100 gold' }));
    const basic = await offer('Basic Pack');
    await waitFor(() => expect(within(basic).getByText(/not enough gold/i, { selector: 'span' })).toBeInTheDocument());
    expect(useLocation.getState().pathname).toBe('/store');
    expect(useOpeningSession.getState().record).toBeNull();
  });

  it('a network failure says the cards are safe if gold went down', async () => {
    mount({ gold: 1000, failOn: [1] });
    const dialog = await openConfirm('Basic Pack');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 100 gold' }));
    const basic = await offer('Basic Pack');
    expect(await within(basic).findByText(/the cards are already in your collection/)).toBeInTheDocument();
    expect(useLocation.getState().pathname).toBe('/store');
  });

  it('buying 3 opens all three; a failure midway keeps what was bought', async () => {
    const { store } = mount({ gold: 1000, failOn: [3], scenarios: ['commons', 'rare'] });
    const basic = await offer('Basic Pack');
    fireEvent.click(within(basic).getByRole('radio', { name: '×3' }));
    const dialog = await openConfirm('Basic Pack');
    expect(within(dialog).getByText(/3 × 100 gold =/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 300 gold' }));
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/packs/open'));
    expect(store.purchases()).toBe(2);
    expect(useOpeningSession.getState().record?.packs).toHaveLength(2);
    expect(useToasts.getState().items.some((t) => /Bought 2 of 3 packs/.test(String(t.title)))).toBe(true);
  });

  it('a card-back drop travels with the pack into the opening', async () => {
    mount({ gold: 1000, backDropOn: [1], scenarios: ['epic'] });
    const dialog = await openConfirm('Premium Pack');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 300 gold' }));
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/packs/open'));
    const pack = currentPack(useOpeningSession.getState().record);
    expect(pack?.cardBack).toMatchObject({ slug: 'phoenix-pyre', rarity: 'epic' });
    expect(pack?.state.hasBack).toBe(true);
    expect(pack?.variant).toBe('premium');
  });

  it('works against the 1.x backend (purchase_card_pack)', async () => {
    const { store } = mount({ gold: 1000, backend: '1.x' });
    const dialog = await openConfirm('Basic Pack');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 100 gold' }));
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/packs/open'));
    expect(store.purchases()).toBe(1);
    const pack = currentPack(useOpeningSession.getState().record);
    expect(pack?.cards).toHaveLength(3);
    expect(pack?.cardBack).toBeNull();
  });

  it('offers to continue an unfinished opening', async () => {
    mount({ gold: 1000 });
    const dialog = await openConfirm('Basic Pack');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pay 100 gold' }));
    await waitFor(() => expect(useLocation.getState().pathname).toBe('/packs/open'));
    expect(await screen.findByRole('button', { name: 'Continue opening' })).toBeInTheDocument();
  });

  it('shows a retry when the packs cannot be loaded, and an empty shelf', async () => {
    const first = mount({ packsError: true });
    expect(await screen.findByText('The store could not be loaded')).toBeInTheDocument();
    first.view.unmount();
    mount({ packs: [] });
    expect(await screen.findByText('No packs on sale right now')).toBeInTheDocument();
  });
});
