import { cx } from '../cx';
import styles from './CountBadge.module.css';

export interface CountBadgeProps {
  count: number;
  /** Prefix "×" (card copies). */
  times?: boolean;
  tone?: 'gold' | 'teal' | 'ruby';
  label?: string;
  className?: string;
}

/** Small gilded disc with a number: card copies (×2), unread counts, new items. */
export function CountBadge({ count, times = false, tone = 'gold', label, className }: CountBadgeProps) {
  return (
    <span className={cx(styles.badge, styles[tone], className)} aria-label={label ?? (times ? `${count} copies` : String(count))} role="img">
      <span aria-hidden="true">{times ? `×${count}` : count}</span>
    </span>
  );
}
