import type { ReactNode } from 'react';
import { cx } from '../cx';
import styles from './ProgressBar.module.css';

export interface ProgressBarProps {
  /** 0..max; omit for an indeterminate (loading) bar. */
  value?: number;
  max?: number;
  /** Accessible name (required: what is progressing). */
  label: string;
  /** Text inside the bar, e.g. "3 / 10" (default none). */
  text?: ReactNode;
  tone?: 'teal' | 'gold' | 'violet';
  size?: 'md' | 'sm';
  className?: string;
}

/** Gilded capsule rail with a glowing crystal fill (challenges, XP, loading). */
export function ProgressBar({ value, max = 1, label, text, tone = 'teal', size = 'md', className }: ProgressBarProps) {
  const determinate = value !== undefined;
  const pct = determinate ? Math.max(0, Math.min(1, value / (max || 1))) * 100 : 0;
  return (
    <div
      className={cx(styles.bar, styles[tone], styles[size], !determinate && styles.indeterminate, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? max : undefined}
      aria-valuenow={determinate ? value : undefined}
    >
      <span className={styles.art} aria-hidden="true">
        <span className={styles.l} />
        <span className={styles.m} />
        <span className={styles.r} />
      </span>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.fill} style={determinate ? { width: `${pct}%` } : undefined} />
      </span>
      {text !== undefined && <span className={styles.text}>{text}</span>}
    </div>
  );
}
