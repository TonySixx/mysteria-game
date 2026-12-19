import { useState, type ReactNode } from 'react';
import { LegalAcceptancePrompt } from './LegalAcceptancePrompt';
import { PrivacyNotice } from './PrivacyNotice';
import { legalStatus, type LegalConsentRecord, type LegalSessionInfo } from './versions';
import styles from './LegalPrompt.module.css';

export interface LegalGateViewProps {
  /** What the player has accepted / seen. With the 2.0 backend from the server record, not metadata. */
  session: LegalSessionInfo;
  /** `services.auth.acceptLegal`. Reject to keep the prompt open with the error. */
  onAccept: (consent: LegalConsentRecord) => Promise<unknown>;
  /** `services.auth.markPrivacySeen`. */
  onPrivacySeen: (version: string) => unknown;
  /** `services.auth.signOut`. */
  onSignOut: () => unknown;
  /**
   * Optional content to gate (made inert while the prompt is open). Without children the
   * prompt itself makes the rest of the page inert.
   */
  children?: ReactNode;
}

/**
 * The gate without data access (tests, dev gallery). The app uses the connected `LegalGate`.
 * When the current Terms are not accepted (the server's verdict with the 2.0 backend, else the
 * metadata copy against `TERMS_VERSION`) a blocking `LegalAcceptancePrompt` covers the app;
 * when only the Privacy Policy changed, a one-time `PrivacyNotice` is shown.
 */
export function LegalGateView({ session, onAccept, onPrivacySeen, onSignOut, children }: LegalGateViewProps) {
  const status = legalStatus(session);
  // Closes at once after a successful accept, before the refreshed record arrives.
  const [acceptedHere, setAcceptedHere] = useState(false);
  const blocked = !status.termsAccepted && !acceptedHere;
  return (
    <>
      {children !== undefined && (
        <div className={styles.gated} inert={blocked}>
          {children}
        </div>
      )}
      {blocked && (
        <LegalAcceptancePrompt
          variant={status.promptVariant}
          termsVersion={status.termsVersion}
          privacyVersion={status.privacyVersion}
          onAccept={onAccept}
          onSignOut={onSignOut}
          onAccepted={() => setAcceptedHere(true)}
        />
      )}
      {!blocked && status.privacyNoticeDue && !acceptedHere && <PrivacyNotice onDismiss={() => onPrivacySeen(status.privacyVersion)} />}
    </>
  );
}
