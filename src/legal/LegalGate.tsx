import type { ReactNode } from 'react';
import { LegalAcceptancePrompt } from './LegalAcceptancePrompt';
import { PrivacyNotice } from './PrivacyNotice';
import { PRIVACY_VERSION, legalStatus, type LegalConsentRecord, type LegalSessionInfo } from './versions';
import styles from './LegalPrompt.module.css';

export interface LegalGateProps {
  /** The signed-in session (`Session` from `src/data` fits). Mount the gate only when signed in. */
  session: LegalSessionInfo;
  /** `services.auth.acceptLegal` — must refresh the session so `session` updates. */
  onAccept: (consent: LegalConsentRecord) => Promise<void>;
  /** `services.auth.markPrivacySeen`. */
  onPrivacySeen: (version: string) => void | Promise<void>;
  /** `services.auth.signOut`. */
  onSignOut: () => void | Promise<void>;
  /** The logged-in app (menu). Rendered underneath; inert while the prompt is open. */
  children: ReactNode;
}

/**
 * Mounted by the app shell after login (ARCHITECTURE §10.6): when the session's accepted Terms
 * version is not `TERMS_VERSION`, a blocking `LegalAcceptancePrompt` covers the menu (which stays
 * visible behind it but cannot be used); when only the Privacy Policy changed, a one-time
 * `PrivacyNotice` is shown. Screens that must not run before acceptance (matchmaking) can check
 * `legalStatus(session).termsAccepted`; the play screen also opens `LegalAcceptancePrompt` itself
 * when the server answers `legal_acceptance_required`.
 */
export function LegalGate({ session, onAccept, onPrivacySeen, onSignOut, children }: LegalGateProps) {
  const status = legalStatus(session);
  return (
    <>
      <div className={styles.gated} inert={!status.termsAccepted}>
        {children}
      </div>
      {!status.termsAccepted && <LegalAcceptancePrompt variant={status.promptVariant} onAccept={onAccept} onSignOut={onSignOut} />}
      {status.privacyNoticeDue && <PrivacyNotice onDismiss={() => onPrivacySeen(PRIVACY_VERSION)} />}
    </>
  );
}
