import type { MouseEvent, ReactNode } from 'react';
import { NEW_TAB_HINT } from './copy';
import styles from './Legal.module.css';

export interface NewTabLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
  /** In-app handling (e.g. open the in-app viewer). The href still works without JavaScript. */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * A link that opens in a new tab so a half-filled form is not lost (registration-consent.md §2.3),
 * announcing that to screen readers.
 */
export function NewTabLink({ href, children, className, onOpen }: NewTabLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className={className ? `${styles.link} ${className}` : styles.link}
      onClick={onOpen}
    >
      {children}
      <span className={styles.visuallyHidden}>{NEW_TAB_HINT}</span>
    </a>
  );
}
