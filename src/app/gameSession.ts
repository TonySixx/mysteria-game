import { useSyncExternalStore } from 'react';
import { audio } from '../audio';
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
export type GameSessionFactory = (auth: ReturnType<typeof getServices>['auth'], options?: GameSessionOptions) => GameSession;

/**
 * The server returned this account to a game nobody on this page asked for: the app was
 * (re)opened while the game ran (30 s reconnect window), or it ended moments ago (`over`, the
 * server still holds it for 5 s). The shell takes the player into it (`GameRejoin`).
 */
export interface RejoinSignal {
  gameId: string;
  over: boolean;
}

interface HolderState {
  session: GameSession | null;
  userId: string | null;
  /**
   * The server has been asked once whether it holds a game for this account (or it cannot be
   * asked: connection closed or failing). Until then home keeps first-visit dialogs back.
   */
  gameChecked: boolean;
  rejoin: RejoinSignal | null;
}

const NO_SESSION: HolderState = { session: null, userId: null, gameChecked: true, rejoin: null };

/** Problems after which the session cannot ask the server soon: stop waiting for the game check. */
const CHECK_BLOCKERS = new Set(['authFailed', 'accountRequired', 'versionRejected', 'sessionReplaced', 'serverUnavailable', 'offline', 'noSession']);

export class GameSessionHolder {
  private state: HolderState = NO_SESSION;
  private pending: GameStart | null = null;
  private readonly listeners = new Set<() => void>();
  private detach: Unsubscribe[] = [];

  private lastSession: Session | null = null;

  constructor(
    private factory: GameSessionFactory,
    private readonly services: () => ReturnType<typeof getServices>,
    /** Called when matchmaking or an AI game start begins (preloads the match audio). */
    private readonly onMatchPending: () => void = () => undefined,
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
    this.lastSession = session;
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

  /** Lets go of the unclaimed start of this game (one that ended while the player was away). */
  discardStartedGame(gameId: string): void {
    const start = this.pending;
    if (!start || start.info.gameId !== gameId) return;
    this.pending = null;
    start.connection.close();
  }

  /** The shell has acted on the rejoin signal (taken the player into the game, or told them it ended). */
  clearRejoin(): void {
    if (!this.state.rejoin) return;
    this.state = { ...this.state, rejoin: null };
    this.emit();
  }

  /** Swaps the factory (dev `?mock=1`) and re-creates the current session with it. */
  useFactory(factory: GameSessionFactory): void {
    this.factory = factory;
    const session = this.lastSession;
    this.closeCurrent();
    if (session) this.open(session.userId);
    this.emit();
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
    let pending = false;
    // A search or AI start ran when the game started: that screen takes the player in itself.
    let requested = false;
    let asked = false;
    const checked = () => {
      if (this.state.session !== session || this.state.gameChecked) return;
      this.state = { ...this.state, gameChecked: true };
      this.emit();
    };
    const check = (status: SessionStatus) => {
      if (asked || this.state.session !== session || this.state.gameChecked) return;
      if (status.connection === 'closed' || (status.problem && CHECK_BLOCKERS.has(status.problem))) {
        checked();
        return;
      }
      if (status.connection !== 'connected') return;
      asked = true;
      if (status.activity.kind === 'inGame') {
        checked();
        return;
      }
      // After its own handshake the session asks the server for a running game; this joins that
      // one question (no second `attemptReconnect` goes out) and learns when it is answered.
      queueMicrotask(() => {
        if (this.state.session !== session) return;
        session.attemptReconnect().then(checked, checked);
      });
    };
    this.detach.push(
      session.status$.subscribe((status) => {
        const { activity } = status;
        const now = activity.kind === 'searching' || activity.kind === 'startingAI';
        if (now && !pending) this.onMatchPending();
        pending = now;
        if (activity.kind !== 'inGame') requested = now;
        check(status);
      }),
      session.onGameStart((connection, snapshot, info) => {
        const stale = this.pending;
        if (stale && stale.connection !== connection) stale.connection.close();
        this.pending = { connection, snapshot, info };
        if (info.reason === 'reconnect' && !requested && this.state.session === session) {
          this.state = { ...this.state, gameChecked: true, rejoin: { gameId: info.gameId, over: snapshot.result != null } };
          this.emit();
        }
      }),
    );
    this.state = { session, userId, gameChecked: false, rejoin: null };
    const status = session.status$.get();
    if (status) check(status);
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
    this.state = NO_SESSION;
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const holder = new GameSessionHolder(createGameSession, getServices, () => audio().prepareScene('match'));
let following: Unsubscribe | null = null;

/** Dev only: `?mock=1` plays against `MockGameSession` (scripted games, no server). */
export function wantsMockSession(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return import.meta.env.DEV && new URLSearchParams(search).get('mock') === '1';
}

/**
 * The player the shell treats as signed in: none while the session only exists to set a new
 * password (`recovery`, a password-reset link) — no game session, legal gate or session problems.
 */
export function signedInPlayer(state: { session: Session | null; recovery?: boolean }): Session | null {
  return state.recovery ? null : state.session;
}

/** Starts following sign-in/sign-out (idempotent; the app shell calls it once). */
export function startGameSessionSync(): Unsubscribe {
  if (!following) {
    let stopped = false;
    let off: Unsubscribe | null = null;
    const follow = () => {
      if (stopped) return;
      const store = getSessionStore();
      const apply = () => {
        const state = store.get();
        if (state.ready) holder.sync(signedInPlayer(state));
      };
      off = store.subscribe(apply);
      apply();
    };
    // Mock mode never creates a real session: follow sign-in only once the mock factory is in.
    // The literal DEV check lets the build drop the mock chunk entirely.
    if (import.meta.env.DEV && wantsMockSession()) {
      void import('./mockGameSession').then(
        (m) => {
          holder.useFactory(m.mockGameSessionFactory);
          follow();
        },
        (error: unknown) => log.error('session', 'mock session unavailable', error),
      );
    } else {
      follow();
    }
    following = () => {
      stopped = true;
      off?.();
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

/**
 * Whether the server has answered if this account has a game in progress (true without a
 * session). Home holds the first-visit welcome back until then, so it never covers a rejoin.
 */
export function useGameChecked(): boolean {
  return useSyncExternalStore(holder.subscribe, () => holder.get().gameChecked);
}

/** The game the server returned this account to on (re)connect, until the shell has acted on it. */
export function useRejoinSignal(): RejoinSignal | null {
  return useSyncExternalStore(holder.subscribe, () => holder.get().rejoin);
}

/** The shell took the player into the game (or told them it ended). */
export function clearRejoin(): void {
  holder.clearRejoin();
}

/** Closes the unclaimed start of a game that already ended (the session forgets it). */
export function discardStartedGame(gameId: string): void {
  holder.discardStartedGame(gameId);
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

/** What the shell shows for a session status: a blocking screen, a banner, or nothing. */
export function sessionNotice(status: SessionStatus | null): { kind: 'block' | 'banner'; problem: string } | null {
  if (!status) return null;
  const { problem, connection } = status;
  if (problem === 'sessionReplaced' || problem === 'versionRejected' || problem === 'authFailed' || problem === 'accountRequired') return { kind: 'block', problem };
  if (problem === 'offline' || problem === 'serverUnavailable') return { kind: 'banner', problem };
  if (connection === 'reconnecting') return { kind: 'banner', problem: 'reconnecting' };
  return null;
}
