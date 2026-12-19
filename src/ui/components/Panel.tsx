import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from '../cx';
import styles from './Panel.module.css';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  /**
   * `ornate` — painted gilded frame with crescent-and-star corner ornaments (big panels, dialogs).
   * `plain` — slim 2 px gold rim with a teal hairline (lists, cards, small boxes).
   * `inset` — darker recessed glass without a gold rim (fields inside a panel).
   */
  variant?: 'ornate' | 'plain' | 'inset';
  /** Inner padding preset. */
  padding?: 'none' | 'sm' | 'md' | 'lg';
  as?: 'section' | 'div' | 'aside' | 'article' | 'form';
  children?: ReactNode;
}

/** Dark indigo glass panel (style bible §1.5: #120F2E at ~85 %, gold rim, inner teal hairline). */
export const Panel = forwardRef<HTMLElement, PanelProps>(function Panel(
  { variant = 'plain', padding = 'md', as: Tag = 'section', className, children, ...rest },
  ref,
) {
  return (
    <Tag ref={ref as never} className={cx(styles.panel, styles[variant], styles[`pad-${padding}`], className)} {...rest}>
      {variant === 'ornate' && <span className={styles.frame} aria-hidden="true" />}
      {children}
    </Tag>
  );
});
