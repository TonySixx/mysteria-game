import type * as React from 'react';
import { useId, type ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Slider.module.css';

export interface SliderProps {
  label: ReactNode;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Shown value; default: value as a percentage of the range. */
  format?: (value: number) => string;
  disabled?: boolean;
  /** Fired when the user releases the thumb (e.g. play a preview sound). */
  onCommit?: (value: number) => void;
  className?: string;
}

/** Native range input styled as a gold rail with a teal crystal fill and gem thumb. */
export function Slider({ label, value, onChange, min = 0, max = 1, step = 0.01, format, disabled, onCommit, className }: SliderProps) {
  const id = useId();
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const text = format ? format(value) : `${Math.round(pct)}%`;
  return (
    <div className={cx(styles.slider, disabled && styles.disabled, className)}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <output htmlFor={id} className={styles.value}>
        {text}
      </output>
      <input
        id={id}
        type="range"
        className={styles.input}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={text}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        onPointerUp={(e) => onCommit?.(Number(e.currentTarget.value))}
        onKeyUp={(e) => onCommit?.(Number(e.currentTarget.value))}
      />
    </div>
  );
}
