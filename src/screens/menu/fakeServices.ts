/**
 * In-memory services for the menus' tests and the `?v2=1&dev=menus` state gallery. Not used by
 * the app. Every call is recorded; any method can be made to fail or wait. Methods the menus do
 * not call reject with `unavailable`.
 */
import { DataError, type DataErrorCode, type Services } from '../../data';
import type { Account, ChallengeBoard, Deck, HeroDef, Profile, Session, SessionEvent, UsernameCheck } from '../../data/types';

export interface FakeWorld {
  session: Session | null;
  account: Account;
  heroes: HeroDef[];
  decks: Deck[];
  board: ChallengeBoard;
  /** Lower-case names the username check reports as taken. */
  taken: string[];
  /** Sign-up answers without a session (e-mail confirmation on). */
  confirmEmail: boolean;
  /** `signUp` gives the account another name (taken meanwhile). */
  adjustUsername: string | null;
  /** `method` (e.g. `auth.signIn`) → rejection code. */
  failures: Record<string, DataErrorCode>;
  /** `method` → never settles (pending states). */
  hang: string[];
  /** Answer delay of every call (ms). */
  delayMs: number;
}

export const FAKE_USER_ID = 'user-fake-1';

export function fakeSession(overrides: Partial<Session> = {}): Session {
  return { userId: FAKE_USER_ID, email: 'player@example.test', username: 'Lumen', accessToken: 'token-1', expiresAt: null, acceptedTermsVersion: null, privacyVersionSeen: null, ...overrides };
}

export function fakeProfile(overrides: Partial<Profile> = {}): Profile {
  return { id: FAKE_USER_ID, username: 'Lumen', rank: 1000, wins: 0, losses: 0, draws: 0, totalGames: 0, heroId: 3, cardBackId: 1, createdAt: null, ...overrides };
}

export const FAKE_HEROES: HeroDef[] = [
  { id: 1, name: 'Fire Mage', image: 'mage', health: 30, abilityName: 'Fireblast', abilityDescription: 'Deal 1 damage.', abilityCost: 2 },
  { id: 2, name: 'Priest', image: 'priest', health: 30, abilityName: 'Heal', abilityDescription: 'Restore 2 health.', abilityCost: 2 },
  { id: 3, name: 'Seer', image: 'seer', health: 30, abilityName: 'Foresight', abilityDescription: 'Draw a card.', abilityCost: 2 },
];

export function fakeDeck(overrides: Partial<Deck> = {}): Deck {
  return { id: 'deck-1', name: 'Starter Deck', isActive: true, cards: [{ cardId: 1, quantity: 30 }], createdAt: null, updatedAt: null, ...overrides };
}

export function fakeWorld(overrides: Partial<FakeWorld> = {}): FakeWorld {
  return {
    session: fakeSession(),
    account: { profile: fakeProfile(), gold: 1250, legal: null, created: false, usernameAdjusted: false },
    heroes: FAKE_HEROES,
    decks: [fakeDeck()],
    board: { active: [], available: [], canClaim: true },
    taken: ['taken', 'admin'],
    confirmEmail: false,
    adjustUsername: null,
    failures: {},
    hang: [],
    delayMs: 0,
    ...overrides,
  };
}

export interface FakeServices {
  services: Services;
  world: FakeWorld;
  /** Method names in call order, e.g. `auth.signIn`. */
  calls: string[];
  /** Arguments of the last call per method. */
  args: Record<string, unknown[]>;
  /** Changes the session as if supabase-js reported it. */
  emit(session: Session | null, event?: SessionEvent): void;
}

export function createFakeServices(overrides: Partial<FakeWorld> = {}, extraAuth: Record<string, unknown> = {}): FakeServices {
  const world = fakeWorld(overrides);
  const calls: string[] = [];
  const args: Record<string, unknown[]> = {};
  const listeners = new Set<(session: Session | null, event: SessionEvent) => void>();

  const emit = (session: Session | null, event: SessionEvent = session ? 'signedIn' : 'signedOut') => {
    world.session = session;
    for (const listener of [...listeners]) listener(session, event);
  };

  function call<T>(name: string, params: unknown[], answer: () => T): Promise<T> {
    calls.push(name);
    args[name] = params;
    if (world.hang.includes(name)) return new Promise<T>(() => undefined);
    const run = () => {
      const code = world.failures[name];
      if (code) throw new DataError(code);
      return answer();
    };
    if (world.delayMs <= 0) {
      try {
        return Promise.resolve(run());
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
    return new Promise<T>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(run());
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      }, world.delayMs),
    );
  }

  const unavailable = (name: string) => (...params: unknown[]) => call(name, params, () => {
    throw new DataError('unavailable');
  });

  const services: Services = {
    auth: {
      getSession: () => call('auth.getSession', [], () => world.session),
      onSessionChange: (listener) => {
        listeners.add(listener);
        queueMicrotask(() => {
          if (listeners.has(listener)) listener(world.session, 'initial');
        });
        return () => {
          listeners.delete(listener);
        };
      },
      signIn: (email, password) =>
        call('auth.signIn', [email, password], () => {
          const session = fakeSession({ email });
          setTimeout(() => emit(session, 'signedIn'), 0);
          return session;
        }),
      signUp: (input) =>
        call('auth.signUp', [input], () => {
          const username = world.adjustUsername ?? input.username;
          const result = { username, usernameAdjusted: world.adjustUsername !== null, session: world.confirmEmail ? null : fakeSession({ email: input.email, username }) };
          if (result.session) {
            world.account = { ...world.account, profile: { ...world.account.profile, username }, created: true };
            const session = result.session;
            setTimeout(() => emit(session, 'signedIn'), 0);
          }
          return result;
        }),
      checkUsername: (username) =>
        call('auth.checkUsername', [username], (): UsernameCheck => {
          const taken = world.taken.includes(username.trim().toLowerCase());
          return { username, available: !taken, problem: taken ? 'taken' : null };
        }),
      acceptLegal: (consent) => call('auth.acceptLegal', [consent], () => world.session),
      // Not offered by this fake (the screen then shows the e-mail path); tests pass their own.
      requestPasswordReset: unavailable('auth.requestPasswordReset') as Services['auth']['requestPasswordReset'],
      updatePassword: unavailable('auth.updatePassword') as Services['auth']['updatePassword'],
      markPrivacySeen: (version) => call('auth.markPrivacySeen', [version], () => undefined),
      refreshSession: () => call('auth.refreshSession', [], () => world.session),
      requestPasswordReset: (email) => call('auth.requestPasswordReset', [email], () => undefined),
      updatePassword: (password) =>
        call('auth.updatePassword', [password.length], () => {
          if (password.length < 6) throw new DataError('weakPassword', { message: 'Password must be at least 6 characters long.', details: { field: 'password' } });
          setTimeout(() => emit(world.session, 'userUpdated'), 0);
        }),
      signOut: () =>
        call('auth.signOut', [], () => {
          setTimeout(() => emit(null, 'signedOut'), 0);
        }),
      ...extraAuth,
    },
    profile: {
      getMyAccount: () => call('profile.getMyAccount', [], () => world.account),
      getMyProfile: () => call('profile.getMyProfile', [], () => world.account.profile),
      getMatchHistory: unavailable('profile.getMatchHistory') as Services['profile']['getMatchHistory'],
      setHero: unavailable('profile.setHero') as Services['profile']['setHero'],
      setUsername: unavailable('profile.setUsername') as Services['profile']['setUsername'],
    },
    catalog: {
      getCards: () => call('catalog.getCards', [], () => []),
      getHeroes: () => call('catalog.getHeroes', [], () => world.heroes),
      getPacks: () => call('catalog.getPacks', [], () => []),
      getChallenges: () => call('catalog.getChallenges', [], () => []),
    },
    collection: {
      getMyCards: () => call('collection.getMyCards', [], () => []),
      getMyGold: () => call('collection.getMyGold', [], () => world.account.gold),
    },
    decks: {
      getMyDecks: () => call('decks.getMyDecks', [], () => world.decks),
      saveDeck: unavailable('decks.saveDeck') as Services['decks']['saveDeck'],
      deleteDeck: unavailable('decks.deleteDeck') as Services['decks']['deleteDeck'],
      setActiveDeck: unavailable('decks.setActiveDeck') as Services['decks']['setActiveDeck'],
    },
    store: { buyPack: unavailable('store.buyPack') as Services['store']['buyPack'] },
    challenges: {
      getMyChallenges: () => call('challenges.getMyChallenges', [], () => world.board.active),
      getBoard: () => call('challenges.getBoard', [], () => world.board),
      accept: unavailable('challenges.accept') as Services['challenges']['accept'],
      claim: unavailable('challenges.claim') as Services['challenges']['claim'],
    },
    leaderboard: { getLeaderboard: unavailable('leaderboard.getLeaderboard') as Services['leaderboard']['getLeaderboard'] },
    cosmetics: {
      getMyCardBacks: unavailable('cosmetics.getMyCardBacks') as Services['cosmetics']['getMyCardBacks'],
      equipCardBack: unavailable('cosmetics.equipCardBack') as Services['cosmetics']['equipCardBack'],
      buyCardBack: unavailable('cosmetics.buyCardBack') as Services['cosmetics']['buyCardBack'],
    },
    features: {
      getFeatures: () => call('features.getFeatures', [], () => ({ buyPacks: true, claimChallenges: true, buyCardBacks: false, equipCardBacks: false, changeUsername: false })),
      legalRecord: () => 'unknown',
    },
  };

  return { services, world, calls, args, emit };
}
