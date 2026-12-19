import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../cx';
import styles from './TextField.module.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label: ReactNode;
  /** Validation message (role=alert, aria-invalid). */
  error?: ReactNode;
  /** Help text under the field. */
  hint?: ReactNode;
  /** Visually hide the label (it stays for screen readers). */
  hideLabel?: boolean;
  /** Element at the end of the field (e.g. show-password button). */
  trailing?: ReactNode;
}

/** Text input in recessed indigo glass with a gold rim that lights teal on focus. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, error, hint, hideLabel, trailing, className, id: idProp, ...rest },
  ref,
) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const describedBy = [error ? `${id}-e` : null, hint ? `${id}-h` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx(styles.field, Boolean(error) && styles.invalid, rest.disabled && styles.disabled, className)}>
      <label htmlFor={id} className={cx(styles.label, hideLabel && 'v2-visually-hidden')}>
        {label}
      </label>
      <span className={styles.control}>
        <input ref={ref} id={id} className={styles.input} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
        {trailing && <span className={styles.trailing}>{trailing}</span>}
      </span>
      {hint && !error && (
        <p id={`${id}-h`} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
});
