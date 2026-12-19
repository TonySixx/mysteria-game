import type { ReactNode } from 'react';
import { cx } from '../cx';
import { Icon, type IconName } from './Icon';
import styles from './EmptyState.module.css';

export interface EmptyStateProps {
  icon?: IconName;
  title: ReactNode;
  message?: ReactNode;
  /** Call to action (usually a Button). */
  action?: ReactNode;
  className?: string;
}

/** Friendly "nothing here yet" block: crest icon, heading, one line and an optional action. */
export function EmptyState({ icon = 'sparkle', title, message, action, className }: EmptyStateProps) {
  return (
    <div className={cx(styles.empty, className)}>
      <span className={styles.crest} aria-hidden="true">
        <Icon name={icon} />
      </span>
      <h3 className={styles.title}>{title}</h3>
      {message && <p className={styles.message}>{message}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
