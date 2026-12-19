/**
 * The game-session types the menus use, from WP-NET (`src/net/session`, see `src/net/README.md`).
 * `PlaySession` is the part of `GameSession` the menus call, so the real session, WP-NET's
 * `MockGameSession` and the scripted test fake all fit.
 */
import type { GameSession } from '../../net/session';

export type {
  AIDifficulty,
  ConnectionState,
  GameStart,
  GameStartInfo,
  GameStartReason,
  GameStartResult,
  OnlinePlayer,
  PresenceStatus,
  SessionActivity,
  SessionError,
  SessionErrorCode,
  SessionProblem,
  SessionStatus,
  ValueStream,
} from '../../net/session';

export type PlaySession = Pick<
  GameSession,
  'status$' | 'onlinePlayers$' | 'connect' | 'findGame' | 'cancelSearch' | 'startAIGame' | 'attemptReconnect' | 'resumeGame' | 'surrender' | 'refreshOnlinePlayers'
>;
