import { cx } from '../cx';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  /** Announced to screen readers; `null` when a parent already announces the busy state. */
  label?: string | null;
  className?: string;
}

/** Rotating rune ring (gold ring, teal runes). With reduced motion it pulses instead of spinning. */
export function Spinner({ size = 'md', label = 'Loading', className }: SpinnerProps) {
  return (
    <span className={cx(styles.spinner, styles[size], className)} role={label ? 'status' : undefined} aria-label={label ?? undefined}>
      <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="v2-spinner-gold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFF1C4" />
            <stop offset="0.5" stopColor="#F2C14E" />
            <stop offset="1" stopColor="#9C6A24" />
          </linearGradient>
        </defs>
        <circle cx="24" cy="24" r="20" fill="none" stroke="url(#v2-spinner-gold)" strokeWidth="3" strokeDasharray="88 38" strokeLinecap="round" className={styles.outer} />
        <g className={styles.inner}>
          {Array.from({ length: 6 }, (_, i) => (
            <path key={i} d="M24 9.5l2 3.5-2 3.5-2-3.5z" fill="#2EE6D6" transform={`rotate(${i * 60} 24 24)`} />
          ))}
        </g>
        <circle cx="24" cy="24" r="4" fill="#2EE6D6" className={styles.core} />
      </svg>
    </span>
  );
}
