import { useId, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import styles from './Checkbox.module.css';

export interface CheckboxProps {
  /** Label content (may contain links, e.g. "I accept the Terms"). */
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  /** Error shown under the box (role=alert). */
  error?: ReactNode;
  name?: string;
  className?: string;
}

/** Native checkbox in a gilded square with a teal check (consent boxes, filters). */
export function Checkbox({ label, checked, onChange, disabled, required, error, name, className }: CheckboxProps) {
  const id = useId();
  return (
    <div className={cx(styles.wrap, disabled && styles.disabled, className)}>
      <span className={styles.row}>
        <span className={styles.boxWrap}>
          <input
            id={id}
            type="checkbox"
            className={styles.input}
            checked={checked}
            disabled={disabled}
            required={required}
            name={name}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-e` : undefined}
            onChange={(e) => {
              playUiSound(e.currentTarget.checked ? UI_SOUNDS.toggleOn : UI_SOUNDS.toggleOff);
              onChange(e.currentTarget.checked);
            }}
          />
          <span className={styles.box} aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
        </span>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
      </span>
      {error && (
        <p id={`${id}-e`} role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
