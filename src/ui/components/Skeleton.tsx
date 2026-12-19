import { cx } from '../cx';
import styles from './Skeleton.module.css';

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  shape?: 'rect' | 'round' | 'text';
  /** Repeat as lines (shape text). */
  lines?: number;
  className?: string;
}

/** Shimmering placeholder while data loads (hidden from assistive tech; pair with aria-busy). */
export function Skeleton({ width, height, shape = 'rect', lines = 1, className }: SkeletonProps) {
  if (shape === 'text' && lines > 1) {
    return (
      <span className={cx(styles.lines, className)} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => (
          <span key={i} className={cx(styles.sk, styles.text)} style={{ width: i === lines - 1 ? '62%' : width }} />
        ))}
      </span>
    );
  }
  return <span className={cx(styles.sk, styles[shape], className)} style={{ width, height }} aria-hidden="true" />;
}
