import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigate, useLocation } from '../../app/router';
import { useSceneStore } from '../../app/sceneStore';
import { getServices, setServices, type CardPack } from '../../data';
import { installFakeStore } from '../store/__fixtures__/fakeStore';
import { resetPurchaseLock } from '../store/purchase';
import { currentPack, OPENING_STORAGE_KEY, useOpeningSession, type BoughtPack } from './openingSession';
import PackOpeningScreen from './PackOpeningScreen';

const basic: Pick<CardPack, 'id' | 'name' | 'image' | 'price'> = { id: 1, name: 'Basic Pack', image: 'basic_pack', price: 100 };
const premium: Pick<CardPack, 'id' | 'name' | 'image' | 'price'> = { id: 2, name: 'Premium Pack', image: 'premium_pack', price: 300 };

async function buy(pack: typeof basic, n = 1): Promise<BoughtPack[]> {
  const out: BoughtPack[] = [];
  for (let i = 0; i < n; i++) out.push({ pack, purchase: await getServices().store.buyPack(pack.id) });
  return out;
}

const pack = () => currentPack(useOpeningSession.getState().record)!;
const phase = () => pack().state.phase;

describe('PackOpeningScreen (no WebGL: the 2D path runs the same machine)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.sessionStorage.clear();
    useOpeningSession.setState({ record: null });
    navigate('/packs/open', undefined, { replace: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    resetPurchaseLock();
    setServices(null);
  });

  it('without a bought pack it says so and links to the store', async () => {
    installFakeStore();
    render(<PackOpeningScreen />);
    expect(await screen.findByText('No pack to open')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to the store' }));
    expect(useLocation.getState().pathname).toBe('/store');
  });

  it('opens, flips one card, reveals the rest and lands on the summary', async () => {
    installFakeStore({ scenarios: ['legendary'] });
    useOpeningSession.getState().start('user-1', await buy(premium));
    render(<PackOpeningScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open pack' }));
    expect(phase()).toBe('opening');
    await act(async () => vi.advanceTimersByTimeAsync(800));
    expect(phase()).toBe('revealing');
    // slot 0 = the legendary (best card in the centre)
    expect(pack().cards[0].name).toBe('Frost Giant'); // server order is kept in the record…
    fireEvent.click(screen.getByRole('button', { name: /Card 2, face down/ })); // …the stage shows the legendary in the middle
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByText('Legendary!')).toBeInTheDocument();
    expect(screen.getAllByText('Sacred Dragon').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal all' }));
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(phase()).toBe('summary');
    expect(await screen.findByRole('region', { name: /Premium Pack/ })).toBeInTheDocument();
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBeNull(); // nothing left to restore
  });

  it('skip works from the sealed pack and from mid-reveal', async () => {
    installFakeStore({ scenarios: ['rare', 'epic'] });
    useOpeningSession.getState().start('user-1', await buy(basic, 2));
    render(<PackOpeningScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect(phase()).toBe('summary');
    expect(pack().state.revealed).toEqual([true, true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Open next pack' }));
    expect(useOpeningSession.getState().record?.index).toBe(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Open pack' }));
    await act(async () => vi.advanceTimersByTimeAsync(800));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(phase()).toBe('summary');
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
  });

  it('keyboard: Enter opens, digits flip by position, Escape skips', async () => {
    installFakeStore({ scenarios: ['commons'] });
    useOpeningSession.getState().start('user-1', await buy(basic));
    render(<PackOpeningScreen />);
    await screen.findByRole('button', { name: 'Open pack' });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(phase()).toBe('opening');
    await act(async () => vi.advanceTimersByTimeAsync(800));
    fireEvent.keyDown(window, { key: '1' });
    expect(pack().state.revealed.filter(Boolean)).toHaveLength(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(phase()).toBe('summary');
  });

  it('a card-back drop is presented after the cards and listed in the summary', async () => {
    installFakeStore({ scenarios: ['epic'], backDropOn: [1] });
    useOpeningSession.getState().start('user-1', await buy(premium));
    render(<PackOpeningScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open pack' }));
    await act(async () => vi.advanceTimersByTimeAsync(800));
    fireEvent.click(screen.getByRole('button', { name: 'Reveal all' }));
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(phase()).toBe('backDrop');
    expect(screen.getByText('New card back!')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(phase()).toBe('summary');
    expect(screen.getByRole('region', { name: /Premium Pack/ })).toHaveTextContent('Phoenix Pyre');
    expect(screen.getByText('New card back')).toBeInTheDocument();
  });

  it('re-entry after a refresh mid-reveal shows the summary; nothing is lost', async () => {
    installFakeStore({ scenarios: ['legendary'] });
    useOpeningSession.getState().start('user-1', await buy(premium));
    const s = useOpeningSession.getState();
    s.dispatch({ type: 'open' });
    s.dispatch({ type: 'settled' });
    s.dispatch({ type: 'flip', index: 2 });
    // "refresh": memory gone, the tab's storage stays
    useOpeningSession.setState({ record: null });
    render(<PackOpeningScreen />);
    await waitFor(() => expect(useOpeningSession.getState().record).not.toBeNull());
    expect(phase()).toBe('summary');
    expect(await screen.findByRole('region', { name: /Premium Pack/ })).toBeInTheDocument();
  });

  it('WebGL unavailable after buying: the 2D reveal shows every card, nothing blocks it', async () => {
    useSceneStore.setState({ status: 'unavailable', error: 'WebGL is not available' });
    installFakeStore({ scenarios: ['legendary'] });
    useOpeningSession.getState().start('user-1', await buy(premium));
    render(<PackOpeningScreen />);
    expect(screen.queryByText(/3D graphics are unavailable/)).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Open pack' }));
    await act(async () => vi.advanceTimersByTimeAsync(800));
    fireEvent.click(screen.getByRole('button', { name: 'Reveal all' }));
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(phase()).toBe('summary');
    for (const name of ['Frost Giant, rare', 'Sacred Dragon, legendary', 'Arcane Wisp, common']) expect(screen.getByRole('button', { name })).toBeDisabled();
    useSceneStore.setState({ status: 'idle', error: null });
  });

  it('a record of another account is never shown', async () => {
    installFakeStore();
    window.sessionStorage.setItem(
      OPENING_STORAGE_KEY,
      JSON.stringify({ v: 1, userId: 'someone-else', createdAt: 1, index: 0, packs: [{ key: 'k', packId: 1, packName: 'Basic Pack', variant: 'basic', price: 100, cards: [], goldBalance: 0, cardBack: null, state: { phase: 'sealed', tear: 0, revealed: [], hasBack: false, backRevealed: false, skipped: false } }] }),
    );
    render(<PackOpeningScreen />);
    expect(await screen.findByText('No pack to open')).toBeInTheDocument();
    await waitFor(() => expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBeNull());
  });
});
