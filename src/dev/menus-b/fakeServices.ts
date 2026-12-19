/**
 * In-memory `Services` for the WP-MENUS-B state gallery (`?v2=1&dev=menus-b`) and the screen
 * tests: a small mutable world (profile, gold, heroes, history, challenges, card backs,
 * leaderboard) with the server's rules for the calls these screens make, plus knobs for latency,
 * failures and never-ending loads. Mirrors the 1.x vs 2.0 backend differences of
 * `src/data/supabase` (TRANSITIONAL paths) so both looks can be designed and tested.
 */
import {
  DataError,
  usernameProblem,
  type Account,
  type CardBack,
  type CardBackCollection,
  type ChallengeBoard,
  type Challenge,
  type DataErrorCode,
  type HeroDef,
  type LeaderboardEntry,
  type LeaderboardPage,
  type LeaderboardQuery,
  type MatchRecord,
  type PlayerChallenge,
  type Profile,
  type Services,
  type Session,
  type UsernameCheck,
} from '../../data';

export type BackendVersion = '1.x' | '2.0';

export interface FakePlayer {
  username: string;
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  heroId: number | null;
  cardBackId: number | null;
}

export interface FakeWorld {
  backend: BackendVersion;
  /** The clock of the world (ms); challenge resets and history dates are relative to it. */
  now: number;
  profile: Profile;
  gold: number;
  heroes: HeroDef[];
  /** Newest first. */
  history: MatchRecord[];
  challenges: Challenge[];
  mine: PlayerChallenge[];
  cardBacks: CardBack[];
  equippedCardBackId: number;
  /** Everyone else on the leaderboard (the signed-in player is added from `profile`). */
  players: FakePlayer[];
  minGamesForWinRate: number;
  /** Usernames that `checkUsername` reports as taken. */
  takenUsernames: string[];
  /** The last rename (2.0: one rename per 30 days). */
  lastRenameAt: number | null;
  /** Release lock-down: buying and equipping card backs are closed until the 2.0 release. */
  releaseLocked?: boolean;
}

/** `area.method` of a service call, e.g. `profile.getMatchHistory`. */
export type FakeMethod = string;

export interface FakeOptions {
  /** Delay of every call (ms). Default 0 (next microtask). */
  latencyMs?: number;
  /** Per-call delay overrides. `Infinity` never settles (designing loading states). */
  latency?: Record<FakeMethod, number>;
  /** Calls that fail with this error code (until cleared). */
  fail?: Record<FakeMethod, DataErrorCode>;
}

export interface FakeServices extends Services {
  readonly world: FakeWorld;
  readonly options: FakeOptions;
  /** Every call made, in order (`area.method`). */
  readonly calls: FakeMethod[];
}

const RENAME_COOLDOWN_MS = 30 * 24 * 3600_000;

function legalStatus() {
  return {
    accepted: true,
    termsVersion: '2.0',
    privacyVersion: '2.0',
    acceptedAt: null,
    currentTermsVersion: '2.0',
    currentPrivacyVersion: '2.0',
    needsAcceptance: false,
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function createFakeServices(world: FakeWorld, options: FakeOptions = {}): FakeServices {
  const calls: FakeMethod[] = [];
  const listeners = new Set<(session: Session | null, event: 'initial' | 'signedIn' | 'signedOut' | 'tokenRefreshed' | 'userUpdated') => void>();

  const session = (): Session => ({
    userId: world.profile.id,
    email: null,
    username: world.profile.username,
    accessToken: 'fake-token',
    expiresAt: null,
    acceptedTermsVersion: '2.0',
    privacyVersionSeen: '2.0',
  });

  /** Runs `fn` after the configured latency, or throws the configured failure. */
  function call<T>(method: FakeMethod, fn: () => T): Promise<T> {
    calls.push(method);
    const delay = options.latency?.[method] ?? options.latencyMs ?? 0;
    if (delay === Infinity) return new Promise<T>(() => {});
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        const code = options.fail?.[method];
        if (code) {
          reject(new DataError(code));
          return;
        }
        try {
          resolve(fn());
        } catch (error) {
          reject(error);
        }
      };
      if (delay > 0) setTimeout(run, delay);
      else queueMicrotask(run);
    });
  }

  const is2 = () => world.backend === '2.0';

  const profileCopy = (): Profile => ({ ...world.profile, cardBackId: is2() ? world.equippedCardBackId : 1 });

  const collection = (): CardBackCollection => {
    if (!is2()) {
      const def = world.cardBacks.find((b) => b.id === 1) ?? world.cardBacks[0];
      return { equippedId: 1, backs: def ? [{ ...def, owned: true, source: 'default', progress: null }] : [], available: false, canBuy: false, canEquip: false };
    }
    const open = !world.releaseLocked;
    return { equippedId: world.equippedCardBackId, backs: clone(world.cardBacks), available: true, canBuy: open, canEquip: open };
  };

  const meAsPlayer = (): FakePlayer => ({
    username: world.profile.username,
    rank: world.profile.rank,
    wins: world.profile.wins,
    losses: world.profile.losses,
    draws: world.profile.draws,
    heroId: world.profile.heroId,
    cardBackId: is2() ? world.equippedCardBackId : null,
  });

  function leaderboard(query: LeaderboardQuery): LeaderboardPage {
    const everyone = [...world.players.map((p) => ({ p, me: false })), { p: meAsPlayer(), me: true }];
    const min = world.minGamesForWinRate;
    const total = (p: FakePlayer) => p.wins + p.losses + p.draws;
    const rate = (p: FakePlayer) => (total(p) >= min && total(p) > 0 ? Math.round((p.wins / total(p)) * 10_000) / 10_000 : null);
    const key = (p: FakePlayer): number | string => {
      switch (query.sort) {
        case 'wins':
          return p.wins;
        case 'losses':
          return p.losses;
        case 'totalGames':
          return total(p);
        case 'winRate':
          return rate(p) ?? -1;
        case 'username':
          return p.username.toLowerCase();
        default:
          return p.rank;
      }
    };
    const pool = query.sort === 'winRate' ? everyone.filter(({ p }) => rate(p) !== null) : everyone;
    // High → low (names Z→A); ties by name A→Z.
    const desc = [...pool].sort((a, b) => {
      const ka = key(a.p);
      const kb = key(b.p);
      if (ka === kb) return a.p.username.localeCompare(b.p.username);
      if (typeof ka === 'string' && typeof kb === 'string') return kb.localeCompare(ka);
      return (kb as number) - (ka as number);
    });
    // Username sorts A→Z by default; everything else high → low.
    const direction = query.direction ?? (query.sort === 'username' ? 'asc' : 'desc');
    const ordered = direction === 'asc' ? [...desc].reverse() : desc;
    // Places exist only in a ranking (rank, wins, win rate, high → low), as on the server.
    const ranking = direction === 'desc' && (query.sort === 'rank' || query.sort === 'wins' || query.sort === 'winRate');
    const toEntry = ({ p, me }: { p: FakePlayer; me: boolean }, position: number | null): LeaderboardEntry => ({
      position,
      username: p.username,
      rank: p.rank,
      wins: p.wins,
      losses: p.losses,
      draws: p.draws,
      totalGames: total(p),
      winRate: rate(p),
      isMe: me,
      heroId: is2() ? p.heroId : null,
      cardBackId: is2() ? p.cardBackId : null,
    });
    const all = ordered.map((row, i) => toEntry(row, ranking ? i + 1 : null));
    const entries = all.slice(0, 100);
    const me = ranking ? (all.find((e) => e.isMe) ?? null) : null;
    return { entries, totalPlayers: everyone.length, minGamesForWinRate: min, me: is2() ? me : null };
  }

  const board = (): ChallengeBoard => {
    const accepted = new Set(world.mine.map((m) => m.challenge.id));
    return { active: clone(world.mine), available: world.challenges.filter((c) => !accepted.has(c.id)), canClaim: true };
  };

  // WP-DATA's password-reset and capability methods (optional in `Services` until every fake has
  // them): spread in, so this fake compiles against the contract before and after they land.
  const passwordMethods = {
    requestPasswordReset: () => call('auth.requestPasswordReset', () => undefined),
    updatePassword: () => call('auth.updatePassword', () => undefined),
  };
  const featureService = {
    features: {
      getFeatures: () =>
        call('features.getFeatures', () => ({
          buyPacks: true,
          claimChallenges: true,
          buyCardBacks: is2() && !world.releaseLocked,
          equipCardBacks: is2() && !world.releaseLocked,
          changeUsername: is2(),
        })),
      legalRecord: (): 'server' | 'metadata' | 'unknown' => (is2() ? 'server' : 'metadata'),
    },
  };

  const services: FakeServices = {
    ...featureService,
    world,
    options,
    calls,
    auth: {
      getSession: () => call('auth.getSession', session),
      onSessionChange(listener) {
        listeners.add(listener);
        queueMicrotask(() => listener(session(), 'initial'));
        return () => listeners.delete(listener);
      },
      signIn: () => call('auth.signIn', session),
      signUp: () => call('auth.signUp', () => ({ session: session(), username: world.profile.username, usernameAdjusted: false })),
      checkUsername: (username) =>
        call('auth.checkUsername', (): UsernameCheck => {
          const problem = usernameProblem(username);
          if (problem) return { username, available: false, problem };
          const taken = world.takenUsernames.some((u) => u.toLowerCase() === username.toLowerCase());
          return { username, available: !taken, problem: taken ? 'taken' : null };
        }),
      acceptLegal: () => call('auth.acceptLegal', () => ({ ...session(), legal: legalStatus() })),
      markPrivacySeen: () => call('auth.markPrivacySeen', () => undefined),
      refreshSession: () => call('auth.refreshSession', session),
      signOut: () => call('auth.signOut', () => undefined),
      ...passwordMethods,
    },
    profile: {
      getMyAccount: () =>
        call('profile.getMyAccount', (): Account => ({ profile: profileCopy(), gold: world.gold, legal: legalStatus(), created: false, usernameAdjusted: false })),
      getMyProfile: () => call('profile.getMyProfile', profileCopy),
      getMatchHistory: (page, pageSize) =>
        call('profile.getMatchHistory', () => {
          const visible = world.history.filter((m) => is2() || m.mode !== 'ai');
          const items = visible.slice(page * pageSize, page * pageSize + pageSize).map((m) => {
            if (is2()) return clone(m);
            // 1.x rows: online games only, no draws, end reasons, turns or any of the 2.0 extras.
            const row: MatchRecord = {
              id: m.id,
              createdAt: m.createdAt,
              opponentName: m.opponentName,
              result: m.result === 'draw' ? 'loss' : m.result,
              won: m.won,
              durationSeconds: m.durationSeconds,
              endReason: null,
              turns: null,
            };
            return row;
          });
          return { items, total: visible.length, hasMore: (page + 1) * pageSize < visible.length };
        }),
      setHero: (heroId) =>
        call('profile.setHero', () => {
          if (!world.heroes.some((h) => h.id === heroId)) throw new DataError('notFound');
          world.profile.heroId = heroId;
        }),
      setUsername: (username) =>
        call('profile.setUsername', () => {
          if (!is2()) throw new DataError('unavailable', { message: 'Changing your username is not available yet.' });
          const problem = usernameProblem(username);
          if (problem) throw new DataError('validation', { details: { problem } });
          if (world.takenUsernames.some((u) => u.toLowerCase() === username.toLowerCase())) throw new DataError('usernameTaken');
          if (world.lastRenameAt !== null && world.now - world.lastRenameAt < RENAME_COOLDOWN_MS)
            throw new DataError('validation', { message: 'You can change your username once every 30 days.', details: { problem: 'rename_too_soon' } });
          world.profile.username = username;
          world.lastRenameAt = world.now;
          for (const l of listeners) l(session(), 'userUpdated');
          return username;
        }),
    },
    catalog: {
      getCards: () => call('catalog.getCards', () => []),
      getHeroes: () => call('catalog.getHeroes', () => clone(world.heroes)),
      getPacks: () => call('catalog.getPacks', () => []),
      getChallenges: () => call('catalog.getChallenges', () => clone(world.challenges)),
    },
    collection: {
      getMyCards: () => call('collection.getMyCards', () => []),
      getMyGold: () => call('collection.getMyGold', () => world.gold),
    },
    decks: {
      getMyDecks: () => call('decks.getMyDecks', () => []),
      saveDeck: () => call('decks.saveDeck', () => ({ deckId: 'd1', isActive: true })),
      deleteDeck: (id) => call('decks.deleteDeck', () => ({ deletedId: id, activeDeckId: null })),
      setActiveDeck: () => call('decks.setActiveDeck', () => undefined),
    },
    store: {
      buyPack: () => call('store.buyPack', () => ({ packId: 1, cards: [], goldBalance: world.gold, cardBack: null })),
    },
    challenges: {
      getMyChallenges: () => call('challenges.getMyChallenges', () => clone(world.mine)),
      getBoard: () => call('challenges.getBoard', board),
      accept: (challengeId) =>
        call('challenges.accept', () => {
          const challenge = world.challenges.find((c) => c.id === challengeId);
          if (!challenge) throw new DataError('notFound');
          if (world.mine.some((m) => m.challenge.id === challengeId)) throw new DataError('alreadyDone');
          const period = challenge.resetPeriod === 'daily' ? 86_400_000 : challenge.resetPeriod === 'weekly' ? 7 * 86_400_000 : null;
          world.mine.push({
            challenge: clone(challenge),
            progress: 0,
            completed: false,
            rewardClaimed: false,
            lastReset: new Date(world.now).toISOString(),
            resetsAt: period === null ? null : new Date(world.now + period).toISOString(),
          });
        }),
      claim: (challengeId) =>
        call('challenges.claim', () => {
          const entry = world.mine.find((m) => m.challenge.id === challengeId);
          if (!entry) throw new DataError('notFound');
          if (entry.rewardClaimed) throw new DataError('alreadyDone');
          if (!entry.completed) throw new DataError('validation', { message: 'This challenge is not completed yet.' });
          entry.rewardClaimed = true;
          world.gold += entry.challenge.rewardGold;
          const unlocked: CardBack[] = [];
          if (is2() && entry.challenge.resetPeriod) {
            for (const back of world.cardBacks) {
              const fits = (entry.challenge.resetPeriod === 'daily' && back.slug === 'ley-line-conduit') || (entry.challenge.resetPeriod === 'weekly' && back.slug === 'astral-astrolabe');
              if (!fits || back.owned || !back.progress) continue;
              back.progress = { ...back.progress, current: back.progress.current + 1 };
              if (back.progress.current >= back.progress.target) {
                back.owned = true;
                back.source = 'challenge';
                back.unlockedAt = new Date(world.now).toISOString();
                unlocked.push(back);
              }
            }
          }
          return {
            challengeId,
            gold: entry.challenge.rewardGold,
            goldBalance: world.gold,
            unlockedCardBacks: unlocked.map(({ id, slug, name, rarity }) => ({ id, slug, name, rarity })),
          };
        }),
    },
    leaderboard: {
      getLeaderboard: (query) => call('leaderboard.getLeaderboard', () => leaderboard(query)),
    },
    cosmetics: {
      getMyCardBacks: () => call('cosmetics.getMyCardBacks', (): CardBackCollection => collection()),
      equipCardBack: (id) =>
        call('cosmetics.equipCardBack', () => {
          if (!is2() && id !== 1) throw new DataError('validation', { message: 'Only the default card back is available.' });
          if (world.releaseLocked) throw new DataError('unavailable');
          const back = world.cardBacks.find((b) => b.id === id);
          if (!back) throw new DataError('notFound');
          if (!back.owned) throw new DataError('forbidden', { message: "You don't own this card back yet." });
          world.equippedCardBackId = id;
        }),
      buyCardBack: (id) =>
        call('cosmetics.buyCardBack', () => {
          if (!is2() || world.releaseLocked) throw new DataError('unavailable', { message: 'Card backs cannot be bought yet.' });
          const back = world.cardBacks.find((b) => b.id === id);
          if (!back) throw new DataError('notFound');
          if (back.owned) throw new DataError('alreadyDone', { message: 'You already own this card back.' });
          if (back.unlockType !== 'gold' || back.priceGold === null)
            throw new DataError('validation', { message: 'This card back cannot be bought; see its description for how to unlock it.' });
          if (world.gold < back.priceGold) throw new DataError('insufficientGold', { details: { missing: back.priceGold - world.gold } });
          world.gold -= back.priceGold;
          back.owned = true;
          back.source = 'purchase';
          back.unlockedAt = new Date(world.now).toISOString();
          return { cardBack: { id: back.id, slug: back.slug, name: back.name, rarity: back.rarity }, goldBalance: world.gold };
        }),
    },
  };
  return services;
}

/** A failure the gallery can toggle on a running fake. */
export function setFailure(fake: FakeServices, method: FakeMethod, code: DataErrorCode | null): void {
  const fail = (fake.options.fail ??= {});
  if (code) fail[method] = code;
  else delete fail[method];
}
