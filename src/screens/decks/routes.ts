import type { RouteDef } from '../../app/routeTypes';

/** Deck list and deck builder. `/decks/new` is `decks.edit` with `deckId: 'new'`. */
export const routes: RouteDef[] = [
  { id: 'decks.list', path: '/decks', title: 'Decks', load: () => import('./DeckListScreen') },
  { id: 'decks.edit', path: '/decks/:deckId', title: 'Deck Builder', load: () => import('./DeckEditorScreen') },
];
