import { useId, type ReactNode } from 'react';
import { cx } from '../cx';
import { Icon } from './Icon';
import styles from './Select.module.css';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  label: ReactNode;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Native <select> (best on touch and with screen readers) in the gilded field style. */
export function Select<T extends string>({ label, value, options, onChange, hideLabel, disabled, className }: SelectProps<T>) {
  const id = useId();
  return (
    <div className={cx(styles.field, disabled && styles.disabled, className)}>
      <label htmlFor={id} className={cx(styles.label, hideLabel && 'v2-visually-hidden')}>
        {label}
      </label>
      <span className={styles.control}>
        <select id={id} className={styles.select} value={value} disabled={disabled} onChange={(e) => onChange(e.currentTarget.value as T)}>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevronDown" className={styles.chevron} />
      </span>
    </div>
  );
}
