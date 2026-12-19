import { useId, type Ref } from 'react';
import { CONSENT_ERROR, CONSENT_LABEL, PRIVACY_NOTICE } from './copy';
import { LEGAL_PAGE_PATHS } from './links';
import { NewTabLink } from './NewTabLink';
import styles from './Legal.module.css';

export interface ConsentCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Shows the error after a submit attempt with the box unticked (`useConsentField` drives it). */
  invalid?: boolean;
  /** Receives the native input so the form can move focus to it. */
  inputRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  /** The privacy notice line under the box (registration-consent.md §2). Default true. */
  showPrivacyNotice?: boolean;
  className?: string;
}

/**
 * Registration / acceptance checkbox with the exact copy of registration-consent.md §2:
 * a native, never pre-ticked checkbox (the parent owns `checked` and must start it `false`),
 * whose label links to the Terms (new tab; clicking the link does not toggle the box), the
 * privacy notice below it, and an accessible error (`role="alert"`, `aria-describedby`,
 * `aria-invalid`). Keep the submit button enabled; on submit call `useConsentField().validate()`.
 */
export function ConsentCheckbox({
  checked,
  onChange,
  invalid = false,
  inputRef,
  disabled = false,
  showPrivacyNotice = true,
  className,
}: ConsentCheckboxProps) {
  const id = useId();
  const inputId = `${id}-consent`;
  const errorId = `${id}-consent-error`;
  return (
    <div className={className ? `${styles.consent} ${className}` : styles.consent} data-invalid={invalid || undefined}>
      <label className={styles.consentRow} htmlFor={inputId}>
        <input
          ref={inputRef}
          id={inputId}
          className={styles.checkbox}
          type="checkbox"
          name="legalConsent"
          checked={checked}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        <span className={styles.consentText}>
          {CONSENT_LABEL.before}
          <NewTabLink href={LEGAL_PAGE_PATHS.terms}>{CONSENT_LABEL.link}</NewTabLink>
          {CONSENT_LABEL.after}
        </span>
      </label>
      {invalid && (
        <p id={errorId} className={styles.error} role="alert">
          {CONSENT_ERROR}
        </p>
      )}
      {showPrivacyNotice && (
        <p className={styles.notice}>
          {PRIVACY_NOTICE.before}
          <NewTabLink href={LEGAL_PAGE_PATHS.privacy}>{PRIVACY_NOTICE.link}</NewTabLink>
          {PRIVACY_NOTICE.after}
        </p>
      )}
    </div>
  );
}
