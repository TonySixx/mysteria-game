import { useId, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import styles from './Segmented.module.css';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Extra line under the label (e.g. "detected"). */
  hint?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string | number> {
  /** Visible group label. */
  label: ReactNode;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Helper text below the control. */
  description?: ReactNode;
  className?: string;
}

/** One-of-N choice as native radio buttons styled like crystal plates (settings: tier, motion, speed). */
export function Segmented<T extends string | number>({ label, options, value, onChange, description, className }: SegmentedProps<T>) {
  const name = useId();
  const descId = `${name}-desc`;
  return (
    <fieldset className={cx(styles.group, className)} aria-describedby={description ? descId : undefined}>
      <legend className={styles.legend}>{label}</legend>
      <div className={styles.options}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label key={String(option.value)} className={cx(styles.option, checked && styles.checked, option.disabled && styles.disabled)}>
              <input
                type="radio"
                className={styles.input}
                name={name}
                value={String(option.value)}
                checked={checked}
                disabled={option.disabled}
                onChange={() => {
                  playUiSound(UI_SOUNDS.tab);
                  onChange(option.value);
                }}
              />
              <span className={styles.face}>
                <span className={styles.text}>{option.label}</span>
                {option.hint && <span className={styles.hint}>{option.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {description && (
        <p id={descId} className={styles.description}>
          {description}
        </p>
      )}
    </fieldset>
  );
}
