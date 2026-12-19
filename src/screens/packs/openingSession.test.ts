import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PackCard, PackPurchase } from '../../data';
import {
  currentPack,
  loadOpeningRecord,
  nextUnseen,
  OPENING_STORAGE_KEY,
  packsLeft,
  packsWaiting,
  parseOpeningRecord,
  useOpeningSession,
  type BoughtPack,
} from './openingSession';

const card = (id: number, rarity: PackCard['rarity'], extra: Partial<PackCard> = {}): PackCard => ({
  id,
  name: `Card ${id}`,
  type: 'unit',
  rarity,
  manaCost: 3,
  attack: 2,
  health: 4,
  effect: '',
  image: `card${id}`,
  isNew: false,
  owned: 2,
  ...extra,
});

const purchase = (cards: PackCard[], extra: Partial<PackPurchase> = {}): PackPurchase => ({ packId: 2, cards, goldBalance: 400, cardBack: null, ...extra });
const premium = { id: 2, name: 'Premium Pack', image: 'premium_pack', price: 300 };
const bought = (n: number): BoughtPack[] => Array.from({ length: n }, (_, i) => ({ pack: premium, purchase: purchase([card(i * 3 + 1, 'epic'), card(i * 3 + 2, 'rare'), card(i * 3 + 3, 'common')]) }));

describe('opening session', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    useOpeningSession.setState({ record: null });
  });
  afterEach(() => window.sessionStorage.clear());

  it('stores what buyPack returned and survives a reload as the summary', () => {
    useOpeningSession.getState().start('user-1', bought(1));
    const stored = JSON.parse(window.sessionStorage.getItem(OPENING_STORAGE_KEY) ?? 'null');
    expect(stored).toMatchObject({ v: 1, userId: 'user-1', index: 0 });
    expect(stored.packs[0]).toMatchObject({ packId: 2, variant: 'premium', price: 300, goldBalance: 400, cardBack: null });

    const { dispatch } = useOpeningSession.getState();
    dispatch({ type: 'open' });
    dispatch({ type: 'settled' });
    dispatch({ type: 'flip', index: 0 });
    // reload
    useOpeningSession.setState({ record: null });
    const restored = useOpeningSession.getState().hydrate('user-1');
    expect(currentPack(restored)?.state).toMatchObject({ phase: 'summary', revealed: [true, true, true] });
  });

  it('does not write on every tear-drag frame', () => {
    useOpeningSession.getState().start('user-1', bought(1));
    const before = window.sessionStorage.getItem(OPENING_STORAGE_KEY);
    useOpeningSession.getState().dispatch({ type: 'tear', amount: 0.3 });
    useOpeningSession.getState().dispatch({ type: 'tear', amount: 0.6 });
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBe(before);
    expect(currentPack(useOpeningSession.getState().record)?.state.tear).toBe(0.6);
  });

  it('walks a multi-pack queue and deletes the copy once the last summary is reached', () => {
    const s = useOpeningSession.getState();
    s.start('user-1', bought(3));
    expect(packsLeft(useOpeningSession.getState().record)).toBe(3);
    expect(packsWaiting(useOpeningSession.getState().record)).toBe(2);
    s.dispatch({ type: 'skip' });
    expect(packsLeft(useOpeningSession.getState().record)).toBe(2);
    expect(packsWaiting(useOpeningSession.getState().record)).toBe(2);
    expect(useOpeningSession.getState().next()).toBe(true);
    expect(useOpeningSession.getState().record?.index).toBe(1);
    expect(packsWaiting(useOpeningSession.getState().record)).toBe(1);
    s.dispatch({ type: 'skip' });
    expect(useOpeningSession.getState().next()).toBe(true);
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).not.toBeNull();
    s.dispatch({ type: 'skip' });
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBeNull();
    expect(useOpeningSession.getState().next()).toBe(false);
    expect(currentPack(useOpeningSession.getState().record)?.state.phase).toBe('summary'); // still on screen
  });

  it('reads a record only for its own user and deletes foreign or broken ones', () => {
    useOpeningSession.getState().start('user-1', bought(2));
    expect(loadOpeningRecord('user-2')).toBeNull();
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBeNull();

    window.sessionStorage.setItem(OPENING_STORAGE_KEY, '{not json');
    expect(loadOpeningRecord('user-1')).toBeNull();
    expect(window.sessionStorage.getItem(OPENING_STORAGE_KEY)).toBeNull();
  });

  it('rejects malformed shapes', () => {
    useOpeningSession.getState().start('user-1', bought(1));
    const good = JSON.parse(window.sessionStorage.getItem(OPENING_STORAGE_KEY) ?? '');
    expect(parseOpeningRecord(JSON.stringify(good))).not.toBeNull();
    const broken = [
      { ...good, v: 2 },
      { ...good, userId: '' },
      { ...good, index: 5 },
      { ...good, packs: [] },
      { ...good, packs: [{ ...good.packs[0], cards: [{ ...good.packs[0].cards[0], rarity: 'mythic' }] }] },
      { ...good, packs: [{ ...good.packs[0], state: { ...good.packs[0].state, revealed: [true] } }] },
      { ...good, packs: [{ ...good.packs[0], cardBack: { id: 'x' } }] },
      { ...good, packs: [{ ...good.packs[0], variant: 'gold' }] },
    ];
    for (const b of broken) expect(parseOpeningRecord(JSON.stringify(b))).toBeNull();
  });

  it('nextUnseen skips packs already summarised', () => {
    useOpeningSession.getState().start('user-1', bought(3));
    const record = useOpeningSession.getState().record!;
    const packs = record.packs.map((p, i) => (i === 1 ? { ...p, state: { ...p.state, phase: 'summary' as const } } : p));
    expect(nextUnseen({ packs, index: 0 })).toBe(2);
    expect(nextUnseen({ packs, index: 2 })).toBe(-1);
  });
});
