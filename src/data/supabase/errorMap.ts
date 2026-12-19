/**
 * Maps whatever supabase-js / fetch threw to a typed, user-presentable `DataError`.
 * 2.0 functions raise `'<code>'` as the message (BACKEND-DESIGN §7.1); 1.x functions and
 * triggers raise Czech or English sentences; PostgREST and GoTrue have their own codes.
 */
import { DataError, type DataErrorCode } from '../errors';
import { DECK_ISSUE_MESSAGES, USERNAME_PROBLEM_MESSAGES, type DeckIssueCode } from '../rules';
import type { UsernameProblem } from '../types';
import { SupabaseFailure, type RawError } from './raw';

/** What the failing call was doing; refines ambiguous database codes. */
export type Operation =
  | 'signIn'
  | 'signUp'
  | 'session'
  | 'legal'
  | 'username'
  | 'profile'
  | 'read'
  | 'deck'
  | 'pack'
  | 'challenge'
  | 'hero'
  | 'cardBack';

type Mapped = [DataErrorCode, string?, Record<string, unknown>?];

const DECK_CODES = new Set<string>(['invalid_cards', 'unknown_card', 'too_many_copies', 'legendary_limit', 'deck_size', 'card_not_owned', 'deck_limit', 'deck_name_invalid']);
const USERNAME_CODES = new Set<string>(['required', 'too_short', 'too_long', 'invalid_characters', 'reserved', 'rename_too_soon']);

/** BACKEND-DESIGN §7.1 codes (exact `message`). */
function fromServerCode(code: string): Mapped | null {
  if (DECK_CODES.has(code)) return ['validation', DECK_ISSUE_MESSAGES[code as DeckIssueCode], { issues: [{ code, message: DECK_ISSUE_MESSAGES[code as DeckIssueCode] }] }];
  if (USERNAME_CODES.has(code)) return ['validation', USERNAME_PROBLEM_MESSAGES[code as UsernameProblem], { problem: code }];
  switch (code) {
    case 'not_signed_in':
      return ['unauthenticated'];
    case 'profile_missing':
      return ['notFound', 'Your account is still being set up. Please try again in a moment.'];
    case 'legal_acceptance_required':
      return ['legalAcceptanceRequired'];
    case 'unknown_pack':
      return ['notFound', 'This card pack is not available any more.'];
    case 'pack_unavailable':
      return ['unavailable', 'This card pack cannot be opened right now. No gold was taken.'];
    case 'gold_limit':
      return ['conflict', 'Your gold balance is already at the maximum.'];
    case 'not_enough_gold':
      return ['insufficientGold'];
    case 'unknown_challenge':
      return ['notFound', 'This challenge is not available any more.'];
    case 'already_accepted':
      return ['alreadyDone', 'You have already accepted this challenge.'];
    case 'not_claimable':
      return ['validation', 'This challenge is not completed yet, or its reward was already claimed.'];
    case 'deck_not_found':
      return ['notFound', 'This deck does not exist any more.'];
    case 'unknown_hero':
      return ['notFound', 'This hero is not available.'];
    case 'unknown_card_back':
      return ['notFound', 'This card back is not available.'];
    case 'not_purchasable':
      return ['validation', 'This card back cannot be bought. See how to unlock it.'];
    case 'already_owned':
      return ['alreadyDone', 'You already own this card back.'];
    case 'not_owned':
      return ['validation', "You haven't unlocked this card back yet."];
    case 'legal_version_mismatch':
      return ['conflict', 'The Terms of Service or the Privacy Policy were just updated. Please read the new version and accept it again.', { reason: 'legal_version_mismatch' }];
    case 'profile_create_failed':
      return ['server', 'Your account could not be set up. Please try again in a moment.'];
    case 'age_not_confirmed':
      return ['validation', 'Please confirm that you are at least 15 and accept the Terms of Service.'];
    case 'taken':
      return ['usernameTaken', USERNAME_PROBLEM_MESSAGES.taken];
    default:
      return null;
  }
}

/** Messages raised by the 1.x functions and triggers. */
function fromLegacyMessage(message: string): Mapped | null {
  if (message.startsWith('Nedostatek zlata')) return ['insufficientGold'];
  if (message.startsWith('Deck cannot contain more than 30 cards')) return fromServerCode('deck_size');
  if (message.startsWith('Legendary cards can only have one copy')) return fromServerCode('legendary_limit');
  if (message.startsWith('purchase_card_pack: unknown pack')) return fromServerCode('unknown_pack');
  if (message.startsWith('purchase_card_pack: you can only buy packs for yourself')) return ['unauthenticated'];
  return null;
}

const NETWORK_TEXT = /failed to fetch|networkerror|network request failed|fetch failed|load failed|err_internet|econnrefused|enotfound|etimedout/i;

function fromPostgrest(raw: RawError, op: Operation | undefined): Mapped {
  const message = raw.message ?? '';
  const byCode = fromServerCode(message) ?? fromLegacyMessage(message);
  if (byCode) return byCode;
  const code = raw.code ?? '';
  if (raw.status === 0 || (code === '' && NETWORK_TEXT.test(message))) return ['network'];
  switch (code) {
    case 'PGRST301':
    case 'PGRST302':
    case 'PGRST303':
      return ['unauthenticated'];
    case 'PGRST116':
      return ['notFound'];
    case 'PGRST202':
    case 'PGRST205':
    case '42P01':
    case '42883':
      return ['unavailable'];
    case '42501':
      return ['forbidden'];
    case '23505':
      if (op === 'signUp' || op === 'username') return ['usernameTaken'];
      if (op === 'challenge') return ['alreadyDone', 'You have already accepted this challenge.'];
      return ['conflict'];
    case '23503':
      return ['notFound'];
    case '23514':
    case '22P02':
    case '22023':
      return ['validation'];
    case '57014':
    case '53300':
    case '53400':
      return ['server'];
    default:
      break;
  }
  if (code.startsWith('PGRST00')) return ['server']; // PostgREST cannot reach the database
  if (raw.status === 401) return ['unauthenticated'];
  if (raw.status === 403) return ['forbidden'];
  if (raw.status === 429) return ['rateLimited'];
  if (raw.status !== undefined && raw.status >= 500) return ['server'];
  return ['unknown'];
}

const SESSION_GONE = new Set(['session_not_found', 'session_expired', 'refresh_token_not_found', 'refresh_token_already_used', 'bad_jwt', 'user_not_found']);

function fromAuth(raw: RawError): Mapped | null {
  const name = raw.name ?? '';
  const code = raw.code ?? '';
  const message = raw.message ?? '';
  if (name === 'AuthRetryableFetchError') return raw.status && raw.status >= 500 ? ['server'] : ['network'];
  if (name === 'AuthSessionMissingError' || SESSION_GONE.has(code)) return ['unauthenticated'];
  // GoTrue names the project's actual policy ("Password should be at least 8 characters.").
  if (name === 'AuthWeakPasswordError' || code === 'weak_password') return ['weakPassword', /password/i.test(message) ? message : undefined, { field: 'password' }];
  if (code === 'same_password') return ['validation', 'Choose a password that is different from your current one.', { field: 'password' }];
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) return ['invalidCredentials'];
  if (code === 'user_already_exists' || code === 'email_exists' || /already registered/i.test(message)) return ['emailTaken'];
  if (code === 'email_not_confirmed' || /email not confirmed/i.test(message)) return ['emailNotConfirmed'];
  if (code === 'email_address_invalid' || /invalid format|valid email/i.test(message)) return ['invalidEmail'];
  if (code.startsWith('over_') || raw.status === 429) return ['rateLimited'];
  if (code === 'signup_disabled') return ['unavailable', 'Registration is closed at the moment.'];
  if (code === 'captcha_failed') return ['validation', 'The security check failed. Please try again.'];
  if (name.startsWith('Auth')) {
    if (raw.status !== undefined && raw.status >= 500) return ['server'];
    return ['unknown'];
  }
  return null;
}

/** Converts anything thrown by a data call. Never throws. */
export function toDataError(error: unknown, op?: Operation): DataError {
  if (error instanceof DataError) return error;
  if (error instanceof SupabaseFailure) {
    const [code, message, details] = fromAuth(error.raw) ?? fromPostgrest(error.raw, op);
    return new DataError(code, { message, details, cause: error });
  }
  if (error instanceof TypeError && NETWORK_TEXT.test(error.message)) return new DataError('network', { cause: error });
  if (error && typeof error === 'object' && ('code' in error || 'name' in error) && 'message' in error) {
    return toDataError(new SupabaseFailure(error as RawError), op);
  }
  return new DataError('unknown', { cause: error });
}
