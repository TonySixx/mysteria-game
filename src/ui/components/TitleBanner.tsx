import type { ElementType, ReactNode } from 'react';
import { cx } from '../cx';
import styles from './TitleBanner.module.css';

export interface TitleBannerProps {
  children: ReactNode;
  /** Heading element (default h1). */
  as?: ElementType;
  size?: 'lg' | 'md' | 'sm';
  id?: string;
  className?: string;
}

/** Gilded heading plaque with a crescent crest (screen and dialog titles); the title is live text. */
export function TitleBanner({ children, as: Tag = 'h1', size = 'md', id, className }: TitleBannerProps) {
  return (
    <Tag id={id} className={cx(styles.banner, styles[size], className)}>
      <span className={styles.art} aria-hidden="true">
        <span className={styles.l} />
        <span className={styles.s} />
        <span className={styles.c} />
        <span className={styles.s2} />
        <span className={styles.r} />
      </span>
      <span className={styles.text}>{children}</span>
    </Tag>
  );
}
