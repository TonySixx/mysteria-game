import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Pill.module.css';

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  size?: 'lg' | 'md' | 'sm';
  /** Leading art (coin, pack icon) that overlaps the left tip like in menu.png. */
  lead?: ReactNode;
  children: ReactNode;
}

/** Gilded capsule with chevron tips and a dark bronze field (menu.png gold counter, pack-opening.png "x3"). */
export function Pill({ size = 'md', lead, className, children, ...rest }: PillProps) {
  return (
    <span className={cx(styles.pill, styles[size], lead !== undefined && styles.withLead, className)} {...rest}>
      <span className={styles.art} aria-hidden="true">
        <span className={styles.l} />
        <span className={styles.m} />
        <span className={styles.r} />
      </span>
      {lead !== undefined && <span className={styles.lead}>{lead}</span>}
      <span className={styles.content}>{children}</span>
    </span>
  );
}
