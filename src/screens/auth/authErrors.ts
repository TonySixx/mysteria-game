import { DATA_ERROR_MESSAGES, isDataError, type DataErrorCode } from '../../data';

export type AuthField = 'email' | 'password' | 'confirm' | 'username' | 'consent';
export type AuthFlow = 'login' | 'register' | 'reset' | 'newPassword';

export interface AuthProblem {
  /** The field to mark, or `null` for a message above the submit button. */
  field: AuthField | null;
  message: string;
  code: DataErrorCode;
}

/** After this long without an answer the login form says the server may be waking up (PARITY 5). */
export const SLOW_LOGIN_MS = 10_000;

/** PARITY 5: what 1.x said when the server did not answer at login. */
export const SLOW_SERVER_MESSAGE = 'The server is not answering yet. It may be waking up — please wait about a minute and try again.';

const FIELD_OF_CODE: Partial<Record<DataErrorCode, AuthField>> = {
  emailTaken: 'email',
  invalidEmail: 'email',
  usernameTaken: 'username',
  weakPassword: 'password',
};

const FIELDS: readonly AuthField[] = ['email', 'password', 'confirm', 'username', 'consent'];

/** Extra guidance per flow where the data layer's sentence alone leaves the player stuck. */
const FLOW_MESSAGES: Partial<Record<AuthFlow, Partial<Record<DataErrorCode, string>>>> = {
  login: {
    invalidCredentials: 'Incorrect e-mail or password. Check both and try again.',
    emailNotConfirmed: 'Please confirm your e-mail address first: open the link we sent you (check the spam folder too), then log in.',
    unauthenticated: 'The login did not complete. Please try again.',
  },
  register: {
    emailTaken: 'An account with this e-mail address already exists. Log in instead, or reset the password.',
  },
  newPassword: {
    unauthenticated: 'This reset link has expired or was opened on another device. Please request a new link.',
  },
};

/** Turns anything an auth call threw into a field or form message (plain English). */
export function authProblem(error: unknown, flow: AuthFlow): AuthProblem {
  if (!isDataError(error)) return { field: null, message: DATA_ERROR_MESSAGES.unknown, code: 'unknown' };
  const detailField = typeof error.details.field === 'string' && (FIELDS as readonly string[]).includes(error.details.field) ? (error.details.field as AuthField) : null;
  const field = flow === 'login' ? null : (detailField ?? FIELD_OF_CODE[error.code] ?? null);
  const message = FLOW_MESSAGES[flow]?.[error.code] ?? error.message;
  return { field, message, code: error.code };
}
