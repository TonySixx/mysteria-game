import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CHECK_FAILED_BODY, CHECK_FAILED_CHECKING, CHECK_FAILED_RETRY, CHECK_FAILED_TITLE, PROMPT_LOGOUT_LABEL } from './copy';
import { useFocusTrap } from './useFocusTrap';
import { useInertSiblings } from './useInertSiblings';
import styles from './LegalPrompt.module.css';

export interface LegalCheckFailedProps {
  /** A new attempt is running (the button shows "Checking…"). */
  checking: boolean;
  onRetry: () => unknown;
  onSignOut: () => unknown;
}

/**
 * Blocks the app while the player's acceptance record cannot be read (review M2): the gate must
 * not fall back to editable metadata on the 2.0 backend. The connected gate retries by itself;
 * the player can retry at once or log out.
 */
export function LegalCheckFailed({ checking, onRetry, onSignOut }: LegalCheckFailedProps) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [signingOut, setSigningOut] = useState(false);
  useFocusTrap(dialogRef, true, titleRef);
  useInertSiblings(overlayRef);
  const signOut = () => {
    setSigningOut(true);
    void Promise.resolve()
      .then(onSignOut)
      .catch(() => undefined)
      .finally(() => setSigningOut(false));
  };
  return createPortal(
    <div ref={overlayRef} className={styles.overlay}>
      <div ref={dialogRef} className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} tabIndex={-1}>
        <div className={styles.form} aria-busy={checking}>
          <h2 ref={titleRef} id={`${id}-title`} className={styles.title} tabIndex={-1}>
            {CHECK_FAILED_TITLE}
          </h2>
          <p id={`${id}-body`} className={styles.body}>
            {CHECK_FAILED_BODY}
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} disabled={checking || signingOut} onClick={() => void onRetry()}>
              {checking ? CHECK_FAILED_CHECKING : CHECK_FAILED_RETRY}
            </button>
            <button type="button" className={styles.secondary} disabled={signingOut} onClick={signOut}>
              {PROMPT_LOGOUT_LABEL}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
