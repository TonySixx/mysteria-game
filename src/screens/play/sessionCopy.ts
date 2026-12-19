import { SESSION_PROBLEM_MESSAGES } from '../../net/session';
import type { SessionError, SessionErrorCode, SessionProblem, SessionStatus } from './sessionTypes';

/** What the player can do about a session problem or a refused request. */
export type SessionAction = 'retry' | 'connect' | 'reload' | 'login' | 'returnToGame' | 'acceptTerms' | 'cancelSearch' | null;

export interface SessionNotice {
  message: string;
  action: SessionAction;
  /** Label of the action button. */
  actionLabel?: string;
  tone: 'info' | 'warning' | 'error';
}

/** WP-NET's texts (`SESSION_PROBLEM_MESSAGES`) with the action that helps. */
const PROBLEMS: Readonly<Record<SessionProblem, SessionNotice | null>> = {
  noSession: null,
  authFailed: { message: SESSION_PROBLEM_MESSAGES.authFailed, action: 'login', actionLabel: 'Log in again', tone: 'error' },
  accountRequired: { message: SESSION_PROBLEM_MESSAGES.accountRequired, action: 'connect', actionLabel: 'Try again', tone: 'warning' },
  versionRejected: { message: SESSION_PROBLEM_MESSAGES.versionRejected, action: 'reload', actionLabel: 'Reload', tone: 'warning' },
  sessionReplaced: { message: SESSION_PROBLEM_MESSAGES.sessionReplaced, action: 'connect', actionLabel: 'Play here', tone: 'warning' },
  serverUnavailable: { message: SESSION_PROBLEM_MESSAGES.serverUnavailable, action: 'connect', actionLabel: 'Retry now', tone: 'warning' },
  offline: { message: SESSION_PROBLEM_MESSAGES.offline, action: null, tone: 'error' },
};

/** The banner for the socket's state (PARITY 11), or null when everything is fine. */
export function connectionNotice(status: SessionStatus): SessionNotice | null {
  if (status.problem) return PROBLEMS[status.problem];
  if (status.connection === 'reconnecting') return { message: 'Connection to the game server lost — reconnecting…', action: null, tone: 'warning' };
  if (status.connection === 'connecting') return { message: 'Connecting to the game server…', action: null, tone: 'info' };
  if (status.connection === 'closed') return { message: 'Not connected to the game server.', action: 'connect', actionLabel: 'Connect', tone: 'warning' };
  return null;
}

type Flow = 'ai' | 'online';

const ERRORS: Readonly<Record<SessionErrorCode, Omit<SessionNotice, 'tone'> | null>> = {
  notSignedIn: { message: 'Please log in again to play.', action: 'login', actionLabel: 'Log in' },
  notConnected: { message: 'Not connected to the game server yet. Please wait a moment and try again.', action: 'retry', actionLabel: 'Try again' },
  busy: { message: 'Another game request is still running. Please wait a moment.', action: null },
  alreadyInGame: { message: 'You are already in a game.', action: 'returnToGame', actionLabel: 'Resume game' },
  cancelled: null,
  timeout: { message: 'The game could not be started in time. Please try again.', action: 'retry', actionLabel: 'Try again' },
  connectionLost: { message: 'The connection to the game server was lost. Please try again.', action: 'retry', actionLabel: 'Try again' },
  serverError: { message: 'The game server refused the request. Please try again.', action: 'retry', actionLabel: 'Try again' },
  legalAcceptanceRequired: { message: 'Please accept the current Terms of Service to play.', action: 'acceptTerms', actionLabel: 'Review the Terms' },
  profileMissing: { message: 'Your player profile is not ready yet. Please try again in a moment.', action: 'retry', actionLabel: 'Try again' },
  rateLimited: { message: 'Too many requests. Please wait a few seconds and try again.', action: 'retry', actionLabel: 'Try again' },
  sessionReplaced: { message: SESSION_PROBLEM_MESSAGES.sessionReplaced, action: 'connect', actionLabel: 'Play here' },
  versionRejected: { message: SESSION_PROBLEM_MESSAGES.versionRejected, action: 'reload', actionLabel: 'Reload' },
  closed: { message: 'The connection to the game server was closed. Please reload the page.', action: 'reload', actionLabel: 'Reload' },
};

/** PARITY 18: the AI picker's exact texts for a timeout and a server failure. */
export const AI_TIMEOUT_MESSAGE = 'The server is not responding. Please try again.';
export const AI_FAILED_MESSAGE = 'The game could not be started. Please try again.';

/** Codes whose refusal comes with the server's own fixed sentence (shown as it is). */
const SERVER_SENTENCE: ReadonlySet<SessionErrorCode> = new Set<SessionErrorCode>(['serverError', 'rateLimited', 'alreadyInGame', 'legalAcceptanceRequired', 'profileMissing', 'notSignedIn']);

/**
 * Message and action for a refused `findGame` / `startAIGame` (null = say nothing, e.g.
 * cancelled). The session's sentence is shown where the server explains the refusal; the
 * action is ours per code. PARITY 18 fixes the AI picker's timeout and failure texts.
 */
export function startErrorNotice(error: SessionError, flow: Flow): SessionNotice | null {
  const said = error.message.trim();
  // WP-NET passes the server's raw `joinGameResponse` code in `details` for refusals it has no
  // own code for (BACKEND-DESIGN §10 §2: not_authenticated, already_searching, server_error).
  const raw = error.details?.toLowerCase();
  if (raw === 'not_authenticated' || raw === 'auth_token_expired') {
    return { message: said || 'Your sign-in has expired. Please log in again.', action: 'login', actionLabel: 'Log in again', tone: 'error' };
  }
  if (raw === 'already_searching') {
    return { message: said || 'You are already searching for an opponent. Cancel that search first.', action: 'cancelSearch', actionLabel: 'Cancel search', tone: 'warning' };
  }
  const base = ERRORS[error.code];
  if (!base) return null;
  const tone = error.code === 'alreadyInGame' || error.code === 'busy' ? 'warning' : 'error';
  if (flow === 'ai' && error.code === 'timeout') return { ...base, message: AI_TIMEOUT_MESSAGE, tone };
  if (flow === 'ai' && error.code === 'serverError') return { ...base, message: AI_FAILED_MESSAGE, tone };
  if (SERVER_SENTENCE.has(error.code) && said) return { ...base, message: said, tone };
  return { ...base, tone };
}
