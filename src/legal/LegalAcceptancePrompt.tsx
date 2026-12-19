import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ConsentCheckbox } from './ConsentCheckbox';
import {
  PROMPT_ACCEPT_LABEL,
  PROMPT_BODY_INTRODUCTION,
  PROMPT_LOGOUT_LABEL,
  PROMPT_SAVE_FAILED,
  PROMPT_SMALL_PRINT,
  PROMPT_TITLE,
  promptBodyUpdate,
} from './copy';
import { useConsentField } from './useConsentField';
import { useFocusTrap } from './useFocusTrap';
import { CONTACT_EMAIL, TERMS_VERSION, type LegalConsentRecord } from './versions';
import { ACCOUNT_DELETION_MAILTO } from './links';
import styles from './LegalPrompt.module.css';

export interface LegalAcceptancePromptProps {
  /** `introduction` for accounts that never accepted, `update` after a Terms version bump. */
  variant: 'introduction' | 'update';
  /** Records the acceptance (`services.auth.acceptLegal`). Reject to show an error and stay open. */
  onAccept: (consent: LegalConsentRecord) => Promise<unknown>;
  /** Always available (`services.auth.signOut`). */
  onSignOut: () => unknown;
  /** After `onAccept` resolved. The gate closes by itself when the refreshed session arrives. */
  onAccepted?: () => void;
}

/**
 * Makes everything else on the page inert while the modal is open (the dialog is a direct
 * child of `<body>`), so neither pointer, keyboard nor screen reader can reach the menu.
 */
function useInertSiblings(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const own = ref.current;
    if (!own || own.parentElement !== document.body) return;
    const changed: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (child === own || !(child instanceof HTMLElement) || child.inert || child.tagName === 'SCRIPT') continue;
      child.inert = true;
      changed.push(child);
    }
    return () => {
      for (const child of changed) child.inert = false;
    };
  }, [ref]);
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message.trim() : '';
  return message || PROMPT_SAVE_FAILED;
}

/**
 * Blocking prompt for existing accounts and after a Terms change (registration-consent.md §3):
 * a modal dialog over the menu that Esc and outside clicks do not close, focus trapped and
 * starting on the heading, with `Log out` always available. Rendered into `document.body`.
 */
export function LegalAcceptancePrompt({ variant, onAccept, onSignOut, onAccepted }: LegalAcceptancePromptProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const consent = useConsentField();
  const [busy, setBusy] = useState<'accept' | 'signOut' | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true, titleRef);
  useInertSiblings(overlayRef);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const record = consent.validate();
    if (!record) return;
    setBusy('accept');
    setSaveError(null);
    try {
      await onAccept(record);
      onAccepted?.();
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const signOut = async () => {
    if (busy) return;
    setBusy('signOut');
    setSaveError(null);
    try {
      await onSignOut();
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const [smallPrintBefore, smallPrintAfter] = PROMPT_SMALL_PRINT.split(CONTACT_EMAIL);
  const dialog = (
    <div ref={overlayRef} className={styles.overlay}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
      >
        <form className={styles.form} onSubmit={submit} noValidate aria-busy={busy !== null}>
          <h2 ref={titleRef} id={titleId} className={styles.title} tabIndex={-1}>
            {PROMPT_TITLE}
          </h2>
          <p id={bodyId} className={styles.body}>
            {variant === 'introduction' ? PROMPT_BODY_INTRODUCTION : promptBodyUpdate(TERMS_VERSION)}
          </p>
          <ConsentCheckbox {...consent.props} disabled={busy !== null} className={styles.consent} />
          {saveError && (
            <p className={styles.saveError} role="alert">
              {saveError}
            </p>
          )}
          <div className={styles.actions}>
            <button type="submit" className={styles.primary} disabled={busy !== null}>
              {PROMPT_ACCEPT_LABEL}
            </button>
            <button type="button" className={styles.secondary} disabled={busy !== null} onClick={signOut}>
              {PROMPT_LOGOUT_LABEL}
            </button>
          </div>
          <p className={styles.smallPrint}>
            {smallPrintBefore}
            <a className={styles.smallPrintLink} href={ACCOUNT_DELETION_MAILTO}>
              {CONTACT_EMAIL}
            </a>
            {smallPrintAfter}
          </p>
        </form>
      </div>
    </div>
  );
  return createPortal(dialog, document.body);
}
