import { useMemo } from 'react';
import { useCatalogCards, useMyCards, useMyDecks } from '../../../data/react/hooks';
import type { CardDef, Deck } from '../../../data/types';
import { catalogMap, ownedMap } from './cardModel';

export interface DeckData {
  catalog: readonly CardDef[];
  byId: ReadonlyMap<number, CardDef>;
  owned: ReadonlyMap<number, number>;
  decks: readonly Deck[];
  /** Nothing to show yet (first load). */
  loading: boolean;
  /** The first failing load (shown with a retry); stale data stays visible when present. */
  error: unknown;
  ready: boolean;
  reload: () => void;
}

const EMPTY_CARDS: readonly CardDef[] = [];
const EMPTY_DECKS: readonly Deck[] = [];

/**
 * Catalogue + owned copies (+ decks) for the deck and collection screens, from the cached data
 * hooks. Values are what the server returned; nothing is computed as truth here.
 */
export function useDeckData({ decks: withDecks = true }: { decks?: boolean } = {}): DeckData {
  const cards = useCatalogCards();
  const mine = useMyCards();
  const decks = useMyDecks(withDecks);

  const catalog = cards.data ?? EMPTY_CARDS;
  const byId = useMemo(() => catalogMap(catalog), [catalog]);
  const owned = useMemo(() => ownedMap(mine.data ?? []), [mine.data]);
  const list = decks.data ?? EMPTY_DECKS;

  const loading = cards.loading || mine.loading || (withDecks && decks.loading);
  const ready = cards.data !== undefined && mine.data !== undefined && (!withDecks || decks.data !== undefined);
  const error = cards.error ?? mine.error ?? (withDecks ? decks.error : null);

  return {
    catalog,
    byId,
    owned,
    decks: list,
    loading: loading && !error,
    error: ready ? null : error,
    ready,
    reload: () => {
      if (cards.error || cards.data === undefined) void cards.reload();
      if (mine.error || mine.data === undefined) void mine.reload();
      if (withDecks && (decks.error || decks.data === undefined)) void decks.reload();
    },
  };
}
