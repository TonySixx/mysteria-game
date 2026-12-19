import { useId, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import styles from './Toggle.module.css';

export interface ToggleProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** On/off switch (role=switch) with a sliding gem and ON/OFF text (not colour alone). */
export function Toggle({ label, checked, onChange, description, disabled, className }: ToggleProps) {
  const id = useId();
  return (
    <div className={cx(styles.row, disabled && styles.disabled, className)}>
      <div className={styles.text}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {description && (
          <p id={`${id}-d`} className={styles.description}>
            {description}
          </p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-d` : undefined}
        disabled={disabled}
        className={cx(styles.switch, checked && styles.on)}
        onClick={() => {
          playUiSound(checked ? UI_SOUNDS.toggleOff : UI_SOUNDS.toggleOn);
          onChange(!checked);
        }}
      >
        <span className={styles.state} aria-hidden="true">
          {checked ? 'ON' : 'OFF'}
        </span>
        <span className={styles.knob} aria-hidden="true" />
      </button>
    </div>
  );
}
