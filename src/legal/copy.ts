/**
 * Exact UI copy from `docs/legal/registration-consent.md` (§2–§4). Do not reword here: change
 * the document first (it is the legal source), then this file. `legal.test.tsx` compares both.
 */
import { CONTACT_EMAIL, MINIMUM_AGE, OPERATOR_NAME } from './versions';

/** A sentence with one linked phrase in it. */
export interface LinkedSentence {
  before: string;
  link: string;
  after: string;
}

export const sentenceText = (s: LinkedSentence): string => `${s.before}${s.link}${s.after}`;

/** Checkbox label; "Terms of Service" links to the Terms page. */
export const CONSENT_LABEL: LinkedSentence = {
  before: `I am at least ${MINIMUM_AGE} years old and I accept the `,
  link: 'Terms of Service',
  after: '.',
};

/** Privacy notice under the checkbox (shown, never ticked). */
export const PRIVACY_NOTICE: LinkedSentence = {
  before: 'Read how we handle your data in our ',
  link: 'Privacy Policy',
  after: '.',
};

export const CONSENT_ERROR = `Please confirm that you are at least ${MINIMUM_AGE} and accept the Terms of Service.`;

/** Registration submit button. */
export const REGISTER_SUBMIT_LABEL = 'Create account';

/** Visually hidden text appended to every link that opens a new tab. */
export const NEW_TAB_HINT = ' (opens in a new tab)';

export const PROMPT_TITLE = 'Terms of Service and Privacy Policy';
export const PROMPT_BODY_INTRODUCTION =
  'Mysteria now has Terms of Service and a Privacy Policy. Please read them and accept the Terms to continue playing.';
export const promptBodyUpdate = (termsVersion: string): string =>
  `We have updated our Terms of Service (version ${termsVersion}). Please read them and accept them to continue playing.`;
export const PROMPT_ACCEPT_LABEL = 'Accept and continue';
export const PROMPT_LOGOUT_LABEL = 'Log out';
export const PROMPT_SMALL_PRINT = `Don't want to continue? You can log out, and you can ask us to delete your account at ${CONTACT_EMAIL}.`;
/** Not in the copy document: shown when saving the acceptance fails and the server gave no message. */
/** Blocking state while the acceptance record cannot be read (review M2). Not part of the reviewed legal copy. */
export const CHECK_FAILED_TITLE = 'Checking your account';
export const CHECK_FAILED_BODY = "We couldn't check whether you have accepted the current Terms of Service. Please check your connection and try again.";
export const CHECK_FAILED_RETRY = 'Try again';
export const CHECK_FAILED_CHECKING = 'Checking…';
export const PROMPT_SAVE_FAILED = 'We could not save your acceptance. Please check your connection and try again.';

export const PRIVACY_UPDATED_TEXT = 'We have updated our Privacy Policy.';
export const PRIVACY_UPDATED_LINK = 'Read what changed';
export const PRIVACY_UPDATED_OK = 'OK';

export const FOOTER_LABELS = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Service',
  contact: 'Contact',
} as const;

/** Optional fourth footer item. */
export const FOOTER_COPYRIGHT = `© 2026 ${OPERATOR_NAME}`;

/** Link on the legal pages back into the game. */
export const BACK_TO_GAME_LABEL = 'Back to Mysteria';
