/**
 * In-memory `Services` for the deck/collection tests and the `?v2=1&dev=decks` state gallery.
 * The deck methods mirror the server (BACKEND-DESIGN §4, §7.2): `save_deck` checks every rule
 * (`validateDeck`, deck limit), a new deck becomes active when asked or when none is,
 * `delete_deck` re-activates the newest playable deck or creates a Starter Deck,
 * `set_active_deck` accepts playable decks only. Not imported by production code.
 */
import { DataError, type DataErrorCode } from '../../../data/errors';
import { normalizeDeckCards, validateDeck, type DeckIssue } from '../../../data/rules';
import type { Services } from '../../../data/services';
import type { Account, CardDef, Deck, DeckCard, HeroDef, OwnedCard, Profile, Session } from '../../../data/types';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../../legal/versions';
import { CATALOG, STARTER_DECK_IDS } from './catalog.fixture';

export interface FakeBackendOptions {
  catalog?: readonly CardDef[];
  /** Copies owned per card id. */
  owned?: ReadonlyMap<number, number> | Record<number, number>;
  decks?: readonly Deck[];
  gold?: number;
  username?: string;
  /** Delay of every call (ms). */
  latency?: number;
  /** Every read fails with this error code (error states). */
  failReads?: DataErrorCode | null;
  /** The next saves are refused with these issues (server-side refusal the client could not foresee). */
  refuseSave?: DeckIssue[] | null;
  /** Writes fail with this error code (e.g. 'network'). */
  failWrites?: DataErrorCode | null;
  /** Writes wait for this promise before they run: a test holds a save open without timing. */
  holdWrites?: Promise<unknown> | null;
}

const delay = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

let idSeq = 0;
export const fakeDeckId = () => `deck-${(++idSeq).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const HEROES: HeroDef[] = [
  { id: 1, name: 'Fire Mage', image: 'fireMageHero', health: 30, abilityName: 'Fireblast', abilityDescription: 'Deal 2 damage to the enemy hero', abilityCost: 2 },
  { id: 2, name: 'Priest', image: 'priestHero', health: 30, abilityName: 'Lesser Heal', abilityDescription: 'Restore 2 health to your hero', abilityCost: 2 },
];

export class FakeBackend {
  readonly catalog: readonly CardDef[];
  owned: Map<number, number>;
  decks: Deck[];
  gold: number;
  options: FakeBackendOptions;
  readonly calls: string[] = [];
  private clock = Date.parse('2026-12-01T12:00:00Z');
  private readonly profile: Profile;
  private readonly session: Session;

  constructor(options: FakeBackendOptions = {}) {
    this.options = options;
    this.catalog = options.catalog ?? CATALOG;
    this.owned = options.owned instanceof Map ? new Map(options.owned) : new Map(Object.entries(options.owned ?? {}).map(([k, v]) => [Number(k), v]));
    this.decks = (options.decks ?? []).map((d) => ({ ...d, cards: normalizeDeckCards(d.cards) }));
    this.gold = options.gold ?? 500;
    const username = options.username ?? 'Merlin';
    this.profile = { id: 'fake-user', username, rank: 1000, wins: 12, losses: 9, draws: 0, totalGames: 21, heroId: 1, cardBackId: 1, createdAt: '2026-11-01T10:00:00Z' };
    this.session = { userId: 'fake-user', email: 'player@example.com', username, accessToken: 'fake-token', expiresAt: null, acceptedTermsVersion: TERMS_VERSION, privacyVersionSeen: PRIVACY_VERSION };
  }

  private now(): string {
    this.clock += 60_000;
    return new Date(this.clock).toISOString();
  }

  private async read<T>(name: string, value: () => T): Promise<T> {
    this.calls.push(name);
    await delay(this.options.latency ?? 0);
    if (this.options.failReads) throw new DataError(this.options.failReads);
    return value();
  }

  private async write<T>(name: string, action: () => T): Promise<T> {
    this.calls.push(name);
    await delay(this.options.latency ?? 0);
    if (this.options.holdWrites) await this.options.holdWrites;
    if (this.options.failWrites) throw new DataError(this.options.failWrites);
    return action();
  }

  private playable(deck: Pick<Deck, 'name' | 'cards'>): boolean {
    // The server ignores the name here, like set_active_deck (legacy 1.x names).
    return validateDeck('deck', deck.cards, { cards: this.catalog, owned: this.owned }).length === 0;
  }

  /** Active first, then most recently changed (the service contract). */
  sortedDecks(): Deck[] {
    const time = (d: Deck) => Date.parse(d.updatedAt ?? d.createdAt ?? '') || 0;
    return [...this.decks].sort((a, b) => Number(b.isActive) - Number(a.isActive) || time(b) - time(a)).map((d) => ({ ...d, cards: d.cards.map((c) => ({ ...c })) }));
  }

  private activate(id: string | null): void {
    this.decks = this.decks.map((d) => ({ ...d, isActive: d.id === id }));
  }

  private starterDeck(): Deck {
    const at = this.now();
    return { id: fakeDeckId(), name: 'Starter Deck', isActive: true, cards: STARTER_DECK_IDS.map((cardId) => ({ cardId, quantity: 2 })), createdAt: at, updatedAt: at };
  }

  readonly services: Services = {
    auth: {
      getSession: async () => this.session,
      onSessionChange: (listener) => {
        queueMicrotask(() => listener(this.session, 'initial'));
        return () => undefined;
      },
      signIn: async () => this.session,
      signUp: async () => ({ session: this.session, username: this.session.username ?? 'Merlin', usernameAdjusted: false }),
      checkUsername: async (username) => ({ username, available: true, problem: null }),
      acceptLegal: async () => this.session,
      requestPasswordReset: async () => undefined,
      updatePassword: async () => undefined,
      markPrivacySeen: async () => undefined,
      refreshSession: async () => this.session,
      signOut: async () => undefined,
    },
    profile: {
      getMyAccount: () =>
        this.read<Account>('getMyAccount', () => ({
          profile: this.profile,
          gold: this.gold,
          legal: { accepted: true, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-11-01T10:00:00Z', currentTermsVersion: TERMS_VERSION, currentPrivacyVersion: PRIVACY_VERSION, needsAcceptance: false },
          created: false,
          usernameAdjusted: false,
        })),
      getMyProfile: () => this.read('getMyProfile', () => this.profile),
      getMatchHistory: () => this.read('getMatchHistory', () => ({ items: [], total: 0, hasMore: false })),
      setHero: async () => undefined,
      setUsername: async (u) => u,
    },
    catalog: {
      getCards: () => this.read('getCards', () => [...this.catalog]),
      getHeroes: () => this.read('getHeroes', () => HEROES),
      getPacks: () => this.read('getPacks', () => [
          {
            id: 1,
            name: 'Basic Pack',
            description: '3 cards, at least one rare.',
            price: 100,
            image: 'basic_pack',
            odds: { weights: { common: 60, uncommon: 25, rare: 10, epic: 4, legendary: 1 }, total: 100 },
            cardCount: 3,
            guaranteed: 'rare',
          },
        ]),
      getChallenges: () => this.read('getChallenges', () => []),
    },
    collection: {
      getMyCards: () =>
        this.read('getMyCards', () => {
          const byId = new Map(this.catalog.map((c) => [c.id, c]));
          const out: OwnedCard[] = [];
          for (const [id, quantity] of this.owned) {
            const card = byId.get(id);
            if (card && quantity > 0) out.push({ card, quantity });
          }
          return out;
        }),
      getMyGold: () => this.read('getMyGold', () => this.gold),
    },
    decks: {
      getMyDecks: () => this.read('getMyDecks', () => this.sortedDecks()),
      saveDeck: (input) =>
        this.write('saveDeck', () => {
          const name = input.name.trim();
          const cards = normalizeDeckCards(input.cards);
          const existing = input.id ? this.decks.find((d) => d.id === input.id) : undefined;
          if (input.id && !existing) throw new DataError('notFound', { message: 'This deck does not exist any more.' });
          const refusal = this.options.refuseSave;
          const issues = refusal?.length ? refusal : validateDeck(name, cards, { cards: this.catalog, owned: this.owned, deckCount: this.decks.length, creating: !existing });
          if (issues.length) throw new DataError('validation', { message: issues[0].message, details: { issues } });
          const at = this.now();
          const activate = Boolean(input.makeActive) || !this.decks.some((d) => d.isActive);
          if (existing) {
            this.decks = this.decks.map((d) => (d.id === existing.id ? { ...d, name, cards, updatedAt: at } : d));
            if (input.makeActive) this.activate(existing.id);
            return { deckId: existing.id, isActive: this.decks.find((d) => d.id === existing.id)?.isActive ?? false };
          }
          const deck: Deck = { id: fakeDeckId(), name, cards, isActive: false, createdAt: at, updatedAt: at };
          this.decks = [...this.decks, deck];
          if (activate) this.activate(deck.id);
          return { deckId: deck.id, isActive: activate };
        }),
      deleteDeck: (id) =>
        this.write('deleteDeck', () => {
          const target = this.decks.find((d) => d.id === id);
          if (!target) throw new DataError('notFound', { message: 'This deck does not exist any more.' });
          this.decks = this.decks.filter((d) => d.id !== id);
          let active = this.decks.find((d) => d.isActive)?.id ?? null;
          if (!active) {
            const time = (d: Deck) => Date.parse(d.updatedAt ?? d.createdAt ?? '') || 0;
            const next = [...this.decks].sort((a, b) => time(b) - time(a)).find((d) => this.playable(d));
            if (next) active = next.id;
            else {
              const starter = this.starterDeck();
              this.decks = [...this.decks, starter];
              active = starter.id;
            }
            this.activate(active);
          }
          return { deletedId: id, activeDeckId: active };
        }),
      setActiveDeck: (id) =>
        this.write('setActiveDeck', () => {
          const deck = this.decks.find((d) => d.id === id);
          if (!deck) throw new DataError('notFound', { message: 'This deck does not exist any more.' });
          const issues = validateDeck(deck.name || 'deck', deck.cards, { cards: this.catalog, owned: this.owned }).filter((i) => i.code !== 'deck_name_invalid');
          if (issues.length) throw new DataError('validation', { message: issues[0].message, details: { issues } });
          this.activate(id);
        }),
    },
    store: {
      buyPack: () => Promise.reject(new DataError('unavailable')),
    },
    challenges: {
      getMyChallenges: () => this.read('getMyChallenges', () => []),
      getBoard: () => this.read('getBoard', () => ({ active: [], available: [], canClaim: true })),
      accept: async () => undefined,
      claim: () => Promise.reject(new DataError('unavailable')),
    },
    leaderboard: {
      getLeaderboard: () => this.read('getLeaderboard', () => ({ entries: [], totalPlayers: 0, minGamesForWinRate: 10, me: null })),
    },
    cosmetics: {
      getMyCardBacks: () => this.read('getMyCardBacks', () => ({ equippedId: 1, backs: [], available: false, canBuy: false, canEquip: false })),
      equipCardBack: async () => undefined,
      buyCardBack: () => Promise.reject(new DataError('unavailable')),
    },
    features: {
      getFeatures: () => this.read('getFeatures', () => ({ buyPacks: true, claimChallenges: true, buyCardBacks: false, equipCardBacks: true, changeUsername: true })),
      legalRecord: () => 'server',
    },
  };
}

/** Convenience for tests: cards list from `[id, quantity]` pairs. */
export const deckOf = (pairs: readonly (readonly [number, number])[]): DeckCard[] => pairs.map(([cardId, quantity]) => ({ cardId, quantity }));
