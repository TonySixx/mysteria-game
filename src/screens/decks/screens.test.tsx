import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteTable, setRouteTable, useLocation } from '../../app/router';
import type { RouteDef } from '../../app/routeTypes';
import { setServices } from '../../data';
import { useToasts } from '../../ui/components/toastStore';
import CollectionScreen from '../collection/CollectionScreen';
import DeckEditorScreen from './DeckEditorScreen';
import DeckListScreen from './DeckListScreen';
import { createScenario, veteranOwned, type ScenarioId } from './testing/scenarios';
import type { FakeBackend, FakeBackendOptions } from './testing/fakeServices';

vi.mock('../../audio', () => ({ audio: () => ({ play: () => {}, setScene: () => {} }) }));
vi.mock('../../audio/react', () => ({ useAudioScene: () => {} }));

const nothing = () => Promise.resolve({ default: () => null });
const ROUTES: RouteDef[] = [
  { id: 'menu.home', path: '/', load: nothing },
  { id: 'decks.list', path: '/decks', load: nothing },
  { id: 'decks.edit', path: '/decks/:deckId', load: nothing },
  { id: 'collection.home', path: '/collection', load: nothing },
  { id: 'store.home', path: '/store', load: nothing },
];

beforeAll(() => {
  // jsdom has no layout observers
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

let backend: FakeBackend;
function start(id: ScenarioId, over: FakeBackendOptions = {}) {
  backend = createScenario(id, { latency: 0, ...over });
  setServices(backend.services, { cached: true });
  return backend;
}
const at = (path: string) => {
  window.history.replaceState(null, '', path);
  useLocation.setState({ pathname: path, search: '', depth: 1 });
};
const toasts = () => useToasts.getState().items.map((t) => t.message).join(' | ');

beforeEach(() => {
  setRouteTable(new RouteTable(ROUTES));
  at('/decks');
});
afterEach(() => {
  setServices(null);
  setRouteTable(null);
  useToasts.setState({ items: [] });
});

describe('deck list (PARITY 94, 4)', () => {
  it('a new player has the Starter Deck, active and complete', async () => {
    start('new');
    render(<DeckListScreen />);
    const tile = await screen.findByRole('article', { name: 'Starter Deck' });
    expect(within(tile).getByText('Active')).toBeInTheDocument();
    expect(within(tile).getByText('30/30')).toBeInTheDocument();
  });

  it('lists the active deck first; clicking another deck makes it active', async () => {
    start('veteran');
    render(<DeckListScreen />);
    const tiles = await screen.findAllByRole('article');
    expect(tiles[0]).toHaveAccessibleName('Frost Tempo');
    await userEvent.click(within(screen.getByRole('article', { name: 'Holy Light Control' })).getByRole('button', { pressed: false, name: /Holy Light Control/ }));
    await waitFor(() => expect(backend.calls).toContain('setActiveDeck'));
    await waitFor(() => expect(screen.getAllByRole('article')[0]).toHaveAccessibleName('Holy Light Control'));
  });

  it('an unfinished deck cannot be made active and says why', async () => {
    start('veteran');
    render(<DeckListScreen />);
    const tile = await screen.findByRole('article', { name: 'Unfinished Shadow' });
    expect(within(tile).getByText('6 cards missing')).toBeInTheDocument(); // short status (review M6)
    await userEvent.click(within(tile).getByRole('button', { pressed: false, name: /Unfinished Shadow/ }));
    expect(await within(tile).findByRole('status')).toHaveTextContent('exactly 30 cards');
    expect(backend.calls.some((c) => c.startsWith('setActiveDeck'))).toBe(false);
  });

  it('delete asks with the 1.x texts and then deletes', async () => {
    start('veteran');
    render(<DeckListScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Dragons!' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm Deletion' });
    expect(dialog).toHaveTextContent('Are you sure you want to delete the deck “Dragons!”? This action cannot be undone.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Dragons!' })).toBeNull());
    expect(toasts()).toContain('“Dragons!” was deleted.');
    // focus lands on a deck tile, not on <body> (review M4)
    await waitFor(() => expect(document.activeElement?.closest('article[data-deck-id]')).not.toBeNull());
  });

  it('a complete 1.x deck with an over-long name plays and can be renamed (review M1)', async () => {
    const decks = createScenario('veteran', { latency: 0 }).options.decks!;
    const legacy = { ...decks.find((d) => d.id === 'd-frost')!, id: 'd-legacy', name: 'My very first deck from the old game (1.x) !!', isActive: false };
    start('veteran', { decks: [...decks, legacy] });
    render(<DeckListScreen />);
    const tile = await screen.findByRole('article', { name: legacy.name });
    expect(within(tile).getByText('Name too long: rename it')).toBeInTheDocument();
    expect(within(tile).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    await userEvent.click(within(tile).getByRole('button', { pressed: false }));
    await waitFor(() => expect(backend.calls).toContain('setActiveDeck'));
    await userEvent.click(within(tile).getByRole('button', { name: `Rename ${legacy.name}` }));
    expect(await screen.findByRole('dialog', { name: 'Rename deck' })).toHaveTextContent('Give the deck a name of 1–40 characters.');
  });

  it('renames through the dialog', async () => {
    start('veteran');
    render(<DeckListScreen />);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename Dragons!' }));
    const field = await screen.findByLabelText('Deck name');
    await userEvent.clear(field);
    await userEvent.type(field, 'Wyrms{Enter}');
    expect(await screen.findByRole('article', { name: 'Wyrms' })).toBeInTheDocument();
  });

  it('at the deck limit "New Deck" explains why', async () => {
    start('limit');
    render(<DeckListScreen />);
    expect(await screen.findByText(/Deck limit reached \(20\)/)).toBeInTheDocument();
  });

  it('empty and error states', async () => {
    start('empty');
    const view = render(<DeckListScreen />);
    expect(await screen.findByText('No decks created yet')).toBeInTheDocument();
    view.unmount();
    setServices(null);
    start('error');
    render(<DeckListScreen />);
    expect(await screen.findByText('Your decks could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

async function openEditor(deckId: string, id: ScenarioId = 'veteran', over: FakeBackendOptions = {}) {
  start(id, over);
  at(`/decks/${deckId}`);
  const view = render(<DeckEditorScreen params={{ deckId }} query={new URLSearchParams()} />);
  await screen.findByRole('region', { name: 'Your deck' });
  return view;
}
const search = (text: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search cards' }), { target: { value: text } });
const gridTile = async (name: string) => within(screen.getByRole('list', { name: /Collection: click a card/ })).findByRole('button', { name: new RegExp(`^${name},`) });

describe('deck builder (PARITY 95, 96, 98, 99)', () => {
  it('shows the deck: name, n/30, curve and the sorted list', async () => {
    await openEditor('d-frost');
    expect(screen.getByLabelText('Deck name')).toHaveValue('Frost Tempo');
    expect(screen.getByText('Ready to play')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Mana curve:/ })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Cards in the deck, 30 of 30' })).toBeInTheDocument();
    expect(screen.getByText(/Collection:/).parentElement).toHaveTextContent(/Collection: \d+\/154/);
  });

  it('adds by click, blocks at the limit with the reason, saves at exactly 30', async () => {
    const view = await openEditor('d-shadow');
    const save = screen.getAllByRole('button', { name: 'Save deck' })[0];
    expect(screen.getByText(/Add 6 more cards to save/)).toBeInTheDocument();
    // a card at the copy limit says why
    const full = backend.options.decks!.find((d) => d.id === 'd-shadow')!.cards.find((c) => c.quantity === 2)!;
    const fullName = (await import('./testing/catalog.fixture')).CATALOG.find((c) => c.id === full.cardId)!.name;
    search(fullName);
    await userEvent.click(await gridTile(fullName));
    expect(await screen.findByRole('status')).toHaveTextContent(/At most 2 copies|You own only/);
    // fill up to 30: six copies of cards the player owns and the deck can still take
    const { CATALOG } = await import('./testing/catalog.fixture');
    const { checkAdd } = await import('./shared/cardModel');
    const owned = veteranOwned();
    let cards = backend.options.decks!.find((d) => d.id === 'd-shadow')!.cards.map((c) => ({ ...c }));
    const picks: string[] = [];
    for (const c of CATALOG) {
      if (picks.length >= 6) break;
      if (checkAdd(c, cards, owned).addable > 0 && c.rarity !== 'legendary') {
        picks.push(c.name);
        const have = cards.find((x) => x.cardId === c.id);
        cards = have ? cards.map((x) => (x.cardId === c.id ? { ...x, quantity: x.quantity + 1 } : x)) : [...cards, { cardId: c.id, quantity: 1 }];
      }
    }
    for (const name of picks) {
      search(name);
      await userEvent.click(await gridTile(name));
    }
    expect(screen.getByText('Ready to play')).toBeInTheDocument();
    await userEvent.click(save);
    await waitFor(() => expect(backend.calls.some((c) => c.startsWith('saveDeck'))).toBe(true));
    await waitFor(() => expect(toasts()).toContain('“Unfinished Shadow” saved.'));
    expect(screen.getByText('All changes saved.')).toBeInTheDocument();
    view.unmount();
  }, 30_000);

  it('shows the server refusal per issue (B27 fix)', async () => {
    await openEditor('d-frost', 'refuse');
    fireEvent.change(screen.getByLabelText('Deck name'), { target: { value: 'Frost Tempo II' } });
    await userEvent.click(screen.getAllByRole('button', { name: 'Save deck' })[0]);
    const refusal = await screen.findByRole('list', { name: 'Why the server did not save the deck' });
    expect(refusal).toHaveTextContent('You can only use cards you own');
    // the line names the card (review L7)
    expect(within(refusal).getAllByRole('listitem')[1].querySelector('b')?.textContent).toMatch(/.+:$/);
    expect(toasts()).toContain('The deck was not saved');
  });

  it('keeps edits made while a save is pending (review H1)', async () => {
    await openEditor('d-frost');
    // hold the save open until the test releases it (no timing)
    let release!: () => void;
    backend.options.holdWrites = new Promise<void>((resolve) => (release = resolve));
    const name = screen.getByLabelText('Deck name');
    fireEvent.change(name, { target: { value: 'Frost Tempo II' } });
    await userEvent.click(screen.getAllByRole('button', { name: 'Save deck' })[0]);
    await waitFor(() => expect(backend.calls).toContain('saveDeck'));
    expect(await screen.findByText('Saving…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo all changes' })).toBeNull();
    fireEvent.change(name, { target: { value: 'Frost Tempo III' } });
    expect(backend.decks.find((d) => d.id === 'd-frost')?.name).toBe('Frost Tempo'); // still held
    backend.options.holdWrites = null;
    await act(async () => release());
    await waitFor(() => expect(toasts()).toContain('“Frost Tempo II” saved.'));
    expect(name).toHaveValue('Frost Tempo III');
    expect(screen.getByText('Unsaved changes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo all changes' })).toBeInTheDocument();
    expect(backend.decks.find((d) => d.id === 'd-frost')?.name).toBe('Frost Tempo II');
  });

  it('keyboard focus stays in the deck list when a row disappears (review M4)', async () => {
    await openEditor('d-frost');
    const rows = screen.getByRole('list', { name: /Cards in the deck/ });
    const single = within(rows).getAllByRole('button', { name: /, 1 in deck/ })[0];
    single.focus();
    fireEvent.keyDown(single, { key: 'Delete' });
    await waitFor(() => expect(single).not.toBeInTheDocument());
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.closest('[data-drop-zone="deck"]')).not.toBeNull();
  });

  it('guards unsaved changes on Back', async () => {
    await openEditor('d-frost');
    fireEvent.change(screen.getByLabelText('Deck name'), { target: { value: 'Renamed' } });
    await userEvent.click(screen.getByRole('button', { name: 'Back to Decks' }));
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Deck name')).toHaveValue('Renamed');
  });

  it('a new deck starts empty as "New Deck"; an unknown id says so', async () => {
    const view = await openEditor('new');
    expect(screen.getByLabelText('Deck name')).toHaveValue('New Deck');
    expect(screen.getByText(/Your deck is empty/)).toBeInTheDocument();
    view.unmount();
    setServices(null);
    start('veteran');
    render(<DeckEditorScreen params={{ deckId: 'nope' }} query={new URLSearchParams()} />);
    expect(await screen.findByText('Deck not found')).toBeInTheDocument();
  });

  it('the Card Abilities guide has the 1.x entries', async () => {
    await openEditor('d-frost');
    await userEvent.click(screen.getByRole('button', { name: 'Card Abilities' }));
    const guide = await screen.findByRole('dialog', { name: 'Card Abilities Guide' });
    for (const h of ['Taunt', 'Divine Shield', 'Frozen', 'Secret', 'Overload', 'Area of Effect (AoE)', 'Card Types', 'Minion', 'Spell']) expect(within(guide).getAllByText(h).length).toBeGreaterThan(0);
  });

  it('empty search result offers a way out', async () => {
    await openEditor('d-frost');
    search('zzzz');
    expect(await screen.findByText('No cards match “zzzz”')).toBeInTheDocument();
    await act(async () => {
      await userEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    });
    expect((await within(screen.getByRole('list', { name: /Collection: click a card/ })).findAllByRole('button', { name: /,/ })).length).toBeGreaterThan(0);
  });
});

describe('collection', () => {
  it('shows every card, progress per rarity and inspect with abilities explained', async () => {
    start('new');
    render(<CollectionScreen />);
    expect(await screen.findByText('Your collection')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Legendary cards collected' })).toHaveAttribute('aria-valuemax', '24');
    search('Light Champion');
    const tile = await within(screen.getByRole('list', { name: /All cards/ })).findByRole('button', { name: /^Light Champion,/ });
    expect(tile).toHaveAccessibleName(/not owned/);
    await userEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'Light Champion' });
    expect(within(dialog).getByText('Divine Shield', { selector: 'dt' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Find it in packs' })).toBeInTheDocument();
  });
});
