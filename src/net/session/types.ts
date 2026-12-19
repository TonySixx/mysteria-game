/**
 * Public types of the game session (one Socket.IO link per signed-in player): lobby presence,
 * matchmaking, AI games, reconnecting, and the hand-over of each started game to the match
 * layer as a `GameConnection`. Domain-level: nothing here names a wire field.
 */
import type { Unsubscribe } from '../../core/emitter';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameConnection, MatchRewards } from '../GameConnection';
import type { ValueStream } from './valueStream';

export type AIDifficulty = 'easy' | 'medium' | 'hard';

/** The socket as the UI should show it. */
export type ConnectionState =
  /** No socket (not signed in yet, or the session was closed). */
  | 'idle'
  /** First connection attempt(s) in progress. */
  | 'connecting'
  | 'connected'
  /** The socket dropped and is being restored with backoff. */
  | 'reconnecting'
  /** Gave up until `connect()` is called (see `problem`). */
  | 'closed';

/** Why the session is not (fully) usable; null when all is well. */
export type SessionProblem =
  /** Not signed in. */
  | 'noSession'
  /** The server refused our token even after a refresh: sign in again. */
  | 'authFailed'
  /** The account is not complete (no profile yet): finish it, then `connect()`. */
  | 'accountRequired'
  /** The server refused this client or protocol version: the page must be reloaded. */
  | 'versionRejected'
  /** The game was opened in another tab or device; `connect()` takes it back here. */
  | 'sessionReplaced'
  /**
   * The server is busy (`SERVER_BUSY`, rate limit) or several attempts failed (asleep,
   * unreachable). Temporary: the session keeps retrying; a banner, never a blocking screen.
   */
  | 'serverUnavailable'
  /** The browser reports no network. */
  | 'offline';

export type SessionActivity =
  | { kind: 'idle' }
  | { kind: 'searching'; since: number }
  | { kind: 'startingAI'; difficulty: AIDifficulty; since: number }
  | {
      kind: 'inGame';
      gameId: string;
      isAIGame: boolean | null;
      /** A match screen holds the game's connection (false after it closed it mid-game). */
      attached: boolean;
      /** The final snapshot arrived. */
      over: boolean;
    };

/** User-facing English text per problem (plain text). */
export const SESSION_PROBLEM_MESSAGES: Readonly<Record<SessionProblem, string>> = {
  noSession: 'Please sign in to play.',
  authFailed: 'Your sign-in has expired. Please sign in again.',
  accountRequired: 'Your account is not ready yet. Please finish setting it up.',
  versionRejected: 'A new version of the game is available. Please reload the page to update.',
  sessionReplaced: 'The game was opened in another tab or device.',
  serverUnavailable: 'Server busy or waking up — retrying…',
  offline: 'You are offline. Check your connection.',
};

export interface SessionStatus {
  connection: ConnectionState;
  activity: SessionActivity;
  problem: SessionProblem | null;
  /** Failed connection attempts in a row (0 when connected). */
  attempts: number;
  /** The signed-in user the socket belongs to. */
  userId: string | null;
}

export type PresenceStatus = 'online' | 'searching' | 'inGame';

export interface OnlinePlayer {
  userId: string;
  username: string;
  rank: number;
  status: PresenceStatus;
  /** This is the local player. */
  isSelf: boolean;
}

export type GameStartReason =
  /** PvP matchmaking found an opponent. */
  | 'matchmaking'
  /** An AI game we asked for. */
  | 'ai'
  /** The server returned us to a running game (after a reconnect or a page reload). */
  | 'reconnect'
  /** `resumeGame()`: a new connection for a running game whose screen was closed. */
  | 'resume'
  /** The server put us in a game we did not ask for any more (e.g. matched while cancelling). */
  | 'unexpected';

export interface GameStartInfo {
  gameId: string;
  /** null when unknown (a game we were returned to after a reload). */
  isAIGame: boolean | null;
  reason: GameStartReason;
  difficulty?: AIDifficulty;
}

export interface GameStart {
  connection: GameConnection;
  /** The game's first authoritative snapshot (also delivered as the connection's first message). */
  snapshot: GameSnapshot;
  info: GameStartInfo;
}

export type SessionErrorCode =
  | 'notSignedIn'
  | 'notConnected'
  /** Another request (search or AI start) is already running. */
  | 'busy'
  /** Already in a running game: finish, resume or surrender it first. */
  | 'alreadyInGame'
  | 'cancelled'
  | 'timeout'
  | 'connectionLost'
  /** The server refused the request (see `message`). */
  | 'serverError'
  /** The server wants the current terms accepted first (open the legal prompt). */
  | 'legalAcceptanceRequired'
  /** The player has no profile yet (create it, e.g. `ensure_my_profile`, then retry). */
  | 'profileMissing'
  /** Too many requests: try again in a moment. */
  | 'rateLimited'
  /** The game was opened in another tab or device (`connect()` takes it back). */
  | 'sessionReplaced'
  | 'versionRejected'
  | 'closed';

export interface SessionError {
  code: SessionErrorCode;
  /** Plain English text for the UI. */
  message: string;
  /** Server details, for logs. */
  details?: string;
}

/** Results instead of rejected promises: nothing a screen forgets to catch can blow up. */
export type GameStartResult = { ok: true; start: GameStart } | { ok: false; error: SessionError };

export type GameStartListener = (connection: GameConnection, firstSnapshot: GameSnapshot, info: GameStartInfo) => void;

export interface GameSession {
  readonly status$: ValueStream<SessionStatus>;
  readonly onlinePlayers$: ValueStream<readonly OnlinePlayer[]>;
  /** (Re)connects now: after `closed` (auth/version/server problems) or to retry early. */
  connect(): void;
  /** Starts PvP matchmaking; resolves when a game starts, the search is cancelled or fails. */
  findGame(): Promise<GameStartResult>;
  cancelSearch(): void;
  /** Starts a game against the AI (15 s timeout, PARITY 18). */
  startAIGame(difficulty: AIDifficulty): Promise<GameStartResult>;
  /**
   * Asks the server whether it holds a running game for us (it keeps one for 30 s after a
   * disconnect) and returns to it. The session also does this by itself after every
   * (re)connect; resolves null when there is none.
   */
  attemptReconnect(): Promise<GameStart | null>;
  /** Called for every game that starts (any reason). Returns an unsubscribe function. */
  onGameStart(listener: GameStartListener): Unsubscribe;
  /**
   * Every `rewardEarned`, also one recorded late (`delayed`, after `recorded: false`) when the
   * match screen may have closed; at most one recorded result per game id (a repeat is
   * ignored). The game's connection gets it too, but only for its own game.
   */
  onRewards(listener: (rewards: MatchRewards, gameId: string | null) => void): Unsubscribe;
  /** A new connection for the running game after its screen closed the previous one. */
  resumeGame(): GameStart | null;
  /** Concedes the running game (also when no screen holds it). */
  surrender(): void;
  /** Asks for a fresh online-player list (rate limited). */
  refreshOnlinePlayers(): void;
  /** Disconnects and releases everything; the session cannot be used afterwards. */
  close(): void;
}
