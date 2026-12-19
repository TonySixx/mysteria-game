/**
 * Versions and identity of the legal documents (remake-design/legal/registration-consent.md §5.2).
 * Single source for the pages, the registration record, the login prompt and the release check
 * (`tools/legal/build-legal.mjs --check` compares these values with `docs/legal/*.md`).
 *
 * - Bump TERMS_VERSION only for changes that need re-acceptance (ToS §12); the login prompt then
 *   asks every player again. The game server keeps its own copy for `legal_acceptance_required`
 *   and must be bumped in the same release.
 * - Bump PRIVACY_VERSION for every published change to the policy (shows a one-time notice).
 * - Anything in `[TO CONFIRM: …]` is an open owner decision; the release check fails on it.
 */
export const TERMS_VERSION = '1.0';
export const PRIVACY_VERSION = '1.0';

/** Shown at the top of both pages. */
export const LEGAL_EFFECTIVE_DATE = '[TO CONFIRM: launch date of Mysteria 2.0]';

/** The operator and controller named in both documents. */
export const OPERATOR_NAME = 'Antonín Fiala';
export const CONTACT_EMAIL = 'magicsoldier2@gmail.com';

/** ToS §2 / registration checkbox. */
export const MINIMUM_AGE = 15;

/**
 * What a player accepts with the checkbox. Structurally identical to `LegalConsent` in
 * `src/data/types.ts`, so `services.auth.acceptLegal` can be passed straight to the gate
 * (`legal/` must not import `data/`, ARCHITECTURE §2.1).
 */
export interface LegalConsentRecord {
  termsVersion: string;
  privacyVersion: string;
  ageConfirmed: true;
}

/** The record for the current documents. Only build it after the box was ticked. */
export function currentConsent(): LegalConsentRecord {
  return { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, ageConfirmed: true };
}

/** The legal fields of a signed-in session (`LegalGateInfo` from `src/data` satisfies it). */
export interface LegalSessionInfo {
  acceptedTermsVersion: string | null;
  privacyVersionSeen: string | null;
  /**
   * The server's record (2.0 backend). When present it decides alone, with the server's current
   * versions — a client built with other version constants never blocks a player the server
   * considers up to date (review M3).
   */
  server?: {
    needsAcceptance: boolean;
    termsVersion: string;
    privacyVersion: string;
    acceptedBefore: boolean;
  };
}

export interface LegalStatus {
  /** The current Terms are accepted; play is allowed. */
  termsAccepted: boolean;
  /** Which prompt text applies when not accepted (registration-consent.md §3). */
  promptVariant: 'introduction' | 'update';
  /** Terms are fine but the Privacy Policy changed since the player last saw it. */
  privacyNoticeDue: boolean;
  /** The versions to show and accept (the server's with the 2.0 backend). */
  termsVersion: string;
  privacyVersion: string;
}

export function legalStatus(session: LegalSessionInfo): LegalStatus {
  const server = session.server;
  if (server) {
    const termsAccepted = !server.needsAcceptance;
    return {
      termsAccepted,
      promptVariant: server.acceptedBefore ? 'update' : 'introduction',
      privacyNoticeDue: termsAccepted && session.privacyVersionSeen !== server.privacyVersion,
      termsVersion: server.termsVersion,
      privacyVersion: server.privacyVersion,
    };
  }
  const termsAccepted = session.acceptedTermsVersion === TERMS_VERSION;
  return {
    termsAccepted,
    promptVariant: session.acceptedTermsVersion ? 'update' : 'introduction',
    privacyNoticeDue: termsAccepted && session.privacyVersionSeen !== PRIVACY_VERSION,
    termsVersion: TERMS_VERSION,
    privacyVersion: PRIVACY_VERSION,
  };
}
