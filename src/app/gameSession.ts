import { useSyncExternalStore } from 'react';
import type { Unsubscribe } from '../core/emitter';
import { log } from '../core/log';
import { getServices, getSessionStore } from '../data';
import type { Session } from '../data/types';
import { createGameSession, type GameSession, type GameSessionOptions, type GameStart, type OnlinePlayer, type SessionStatus } from '../net/session';

/**
 * The app's one game session (WP-NET: socket, lobby presence, matchmaking, AI games,
 * reconnect). `net/session` may only type-import the data layer, so the instance is made here:
 *
 * - created when a player signs in (`createGameSession(getServices().auth, …)`), closed on
 *   sign-out or account switch, so logging out closes the socket (PARITY 9);
 * - every game start is captured the moment it fires (`onGameStart`), so a start that happens
 *   while the app navigates to the match screen is never lost: the match screen calls
 *   `takeStartedGame()` on mount and falls back to `getGameSession()?.resumeGame()`.
 *
 * Screens: `useGameSession()`, `useGameSessionStatus()`, `useOnlinePlayers()`.
 */
type Factory = (auth: ReturnType<typeof getServices>['auth'], options?: GameSessionOptions) => GameSession;

interface HolderState {
  session: GameSession | null;
  userId: string | null;
}

export class GameSessionHolder {
  private state: HolderState = { session: null, userId: null };
  private pending: GameStart | null = null;
  private readonly listeners = new Set<() => void>();
  private detach: Unsubscribe[] = [];

  constructor(
    private readonly factory: Factory,
    private readonly services: () => ReturnType<typeof getServices>,
  ) {}

  readonly get = (): HolderState => this.state;

  readonly subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Follows the auth session: creates, keeps or closes the game session. */
  sync(session: Session | null): void {
    const userId = session?.userId ?? null;
    if (userId === this.state.userId) return;
    this.closeCurrent();
    if (userId) this.open(userId);
    this.emit();
  }

  /** The started game nobody has claimed yet (cleared by this call). */
  takeStartedGame(): GameStart | null {
    const start = this.pending;
    this.pending = null;
    return start;
  }

  /** Closes everything (sign-out, tests). */
  reset(): void {
    this.closeCurrent();
    this.emit();
  }

  private open(userId: string): void {
    const services = this.services();
    let session: GameSession;
    try {
      session = this.factory(services.auth, {
        getUsername: () =>
          services.profile
            .getMyProfile()
            .then((p) => p.username)
            .catch(() => null),
      });
    } catch (error) {
      log.error('session', 'could not create the game session', error);
      return;
    }
    this.detach.push(
      session.onGameStart((connection, snapshot, info) => {
        const stale = this.pending;
        if (stale && stale.connection !== connection) stale.connection.close();
        this.pending = { connection, snapshot, info };
      }),
    );
    this.state = { session, userId };
  }

  private closeCurrent(): void {
    for (const off of this.detach) off();
    this.detach = [];
    this.pending?.connection.close();
    this.pending = null;
    if (this.state.session) {
      try {
        this.state.session.close();
      } catch (error) {
        log.warn('session', 'closing the game session failed', error);
      }
    }
    this.state = { session: null, userId: null };
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const holder = new GameSessionHolder(createGameSession, getServices);
let following: Unsubscribe | null = null;

/** Starts following sign-in/sign-out (idempotent; the app shell calls it once). */
export function startGameSessionSync(): Unsubscribe {
  if (!following) {
    const store = getSessionStore();
    const apply = () => {
      const { ready, session } = store.get();
      if (ready) holder.sync(session);
    };
    const off = store.subscribe(apply);
    apply();
    following = () => {
      off();
      following = null;
    };
  }
  return following;
}

/** The current game session, or null when signed out. */
export function getGameSession(): GameSession | null {
  return holder.get().session;
}

/** The game start that fired since the last call (match screen: claim on mount). */
export function takeStartedGame(): GameStart | null {
  return holder.takeStartedGame();
}

/** Closes the session now (sign-out flows call `auth.signOut()`; this is for tests/tools). */
export function closeGameSession(): void {
  holder.reset();
}

export function useGameSession(): GameSession | null {
  return useSyncExternalStore(holder.subscribe, () => holder.get().session);
}

const NO_STATUS = { get: (): SessionStatus | null => null, subscribe: () => () => undefined };
const NO_PLAYERS: readonly OnlinePlayer[] = [];

/** Connection state, activity and problem of the game session (null when signed out). */
export function useGameSessionStatus(): SessionStatus | null {
  const session = useGameSession();
  const stream = session?.status$ ?? NO_STATUS;
  return useSyncExternalStore(stream.subscribe, stream.get);
}

/** Lobby presence list (empty when signed out). */
export function useOnlinePlayers(): readonly OnlinePlayer[] {
  const session = useGameSession();
  const stream = session?.onlinePlayers$ ?? { get: () => NO_PLAYERS, subscribe: NO_STATUS.subscribe };
  return useSyncExternalStore(stream.subscribe, stream.get);
}
