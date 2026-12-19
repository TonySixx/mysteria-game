/**
 * Typed, user-presentable errors of the data layer. Every service method rejects with a
 * `DataError` (never a raw Supabase/fetch error), so screens can show `error.message` as is
 * (English, one or two short sentences) and branch on `error.code` (PARITY 99, 103).
 */

export type DataErrorCode =
  /** No connection / request failed before reaching the server. Retryable. */
  | 'network'
  /** The service answered with a server-side failure (5xx, unexpected database error). Retryable. */
  | 'server'
  /** Not signed in, or the session expired and could not be refreshed. */
  | 'unauthenticated'
  /** Signed in but not allowed (RLS / permission denied). */
  | 'forbidden'
  /** The row does not exist (deleted deck, unknown pack, missing profile). */
  | 'notFound'
  /** Input rejected by a rule (deck rules, username rules, …). `details.issues` may list them. */
  | 'validation'
  /** A concurrent change or a uniqueness conflict. */
  | 'conflict'
  /** The purchase needs more gold than the player has. `details.missing` when known. */
  | 'insufficientGold'
  /** Already owned / already accepted / already claimed. */
  | 'alreadyDone'
  | 'invalidCredentials'
  | 'emailTaken'
  | 'usernameTaken'
  | 'weakPassword'
  | 'invalidEmail'
  | 'emailNotConfirmed'
  | 'rateLimited'
  /** The game server or database refuses until the current Terms are accepted. */
  | 'legalAcceptanceRequired'
  /** The feature needs a backend change that is not deployed yet. */
  | 'unavailable'
  | 'unknown';

export const DATA_ERROR_MESSAGES: Readonly<Record<DataErrorCode, string>> = {
  network: "Can't reach the server. Check your connection and try again.",
  server: 'Something went wrong on our side. Please try again in a moment.',
  unauthenticated: 'Your session has expired. Please log in again.',
  forbidden: "You can't do that with this account.",
  notFound: 'That item no longer exists. Please reload and try again.',
  validation: 'Some of the entered values are not valid.',
  conflict: 'That was changed in the meantime. Please reload and try again.',
  insufficientGold: 'Not enough gold.',
  alreadyDone: 'That has already been done.',
  invalidCredentials: 'Incorrect e-mail or password.',
  emailTaken: 'An account with this e-mail address already exists.',
  usernameTaken: 'Username already taken.',
  weakPassword: 'Password must be at least 6 characters long.',
  invalidEmail: 'Please enter a valid e-mail address.',
  emailNotConfirmed: 'Please confirm your e-mail address first, then log in.',
  rateLimited: 'Too many attempts. Please wait a minute and try again.',
  legalAcceptanceRequired: 'Please accept the Terms of Service to continue playing.',
  unavailable: 'This is not available yet.',
  unknown: 'Something went wrong. Please try again.',
};

const RETRYABLE: ReadonlySet<DataErrorCode> = new Set<DataErrorCode>(['network', 'server', 'rateLimited']);

export interface DataErrorOptions {
  /** Overrides the default user message for the code. Must be user-presentable English. */
  message?: string;
  /** The original error (for logs; never shown). */
  cause?: unknown;
  /** Structured extras, e.g. `{ missing: 120 }` or `{ issues: DeckIssue[] }`. */
  details?: Record<string, unknown>;
}

export class DataError extends Error {
  readonly code: DataErrorCode;
  readonly details: Readonly<Record<string, unknown>>;
  /** Trying again may succeed (network, server, rate limit). */
  readonly retryable: boolean;

  constructor(code: DataErrorCode, options: DataErrorOptions = {}) {
    super(options.message ?? DATA_ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'DataError';
    this.code = code;
    this.details = options.details ?? {};
    this.retryable = RETRYABLE.has(code);
  }
}

export function isDataError(error: unknown, code?: DataErrorCode): error is DataError {
  return error instanceof DataError && (code === undefined || error.code === code);
}

/** The message to show for anything a data call threw (non-DataErrors get the generic text). */
export function userMessage(error: unknown): string {
  return error instanceof DataError ? error.message : DATA_ERROR_MESSAGES.unknown;
}
