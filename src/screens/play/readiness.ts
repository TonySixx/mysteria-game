import { deckSize, DECK_SIZE } from '../../data';
import { useHeroes, useMyAccount, useMyDecks, useSession } from '../../data/react/hooks';
import type { Deck, HeroDef } from '../../data/types';
import type { SessionStatus } from './sessionTypes';

/** Why the player cannot start a game right now, with the way forward. */
export type Blocker =
  | { kind: 'loading' }
  | { kind: 'decksFailed'; message: string }
  | { kind: 'noDeck'; message: string }
  | { kind: 'incompleteDeck'; message: string; cards: number }
  | { kind: 'noServer'; message: string }
  | { kind: 'connecting'; message: string };

/** PARITY §4.12: the 1.x warning, word for word. */
export const NO_DECK_MESSAGE = 'You need to select an active deck before starting a game!';

/** 1.x hero id default (`profiles.hero_id` = 1). */
const DEFAULT_HERO_ID = 1;

export interface PlayReadiness {
  deck: Deck | null;
  hero: HeroDef | null;
  decksLoading: boolean;
  reloadDecks: () => void;
  /** null = ready to play. */
  blocker: Blocker | null;
}

/** The deck check (PARITY 13/14) and the server connection both play screens need. */
export function usePlayReadiness(hasSession: boolean, status: SessionStatus): PlayReadiness {
  const { session } = useSession();
  const signedIn = session !== null;
  const decks = useMyDecks(signedIn);
  const account = useMyAccount(signedIn);
  const heroes = useHeroes();
  const deck = decks.data?.find((d) => d.isActive) ?? null;
  const heroId = account.data?.profile.heroId ?? DEFAULT_HERO_ID;
  const hero = heroes.data?.find((h) => h.id === heroId) ?? null;

  let blocker: Blocker | null = null;
  if (!decks.data) {
    blocker = decks.error ? { kind: 'decksFailed', message: 'Your decks could not be loaded.' } : { kind: 'loading' };
  } else if (!deck) {
    blocker = { kind: 'noDeck', message: NO_DECK_MESSAGE };
  } else if (deckSize(deck.cards) !== DECK_SIZE) {
    const cards = deckSize(deck.cards);
    blocker = { kind: 'incompleteDeck', cards, message: `Your active deck “${deck.name}” has ${cards} of ${DECK_SIZE} cards. Complete it in the Deck Builder, or choose another deck.` };
  } else if (!hasSession) {
    blocker = { kind: 'noServer', message: 'The game server is not available right now. Please try again later.' };
  } else if (status.connection !== 'connected') {
    blocker = { kind: 'connecting', message: 'Connecting to server…' };
  }

  return { deck, hero, decksLoading: decks.loading, reloadDecks: decks.reload, blocker };
}
