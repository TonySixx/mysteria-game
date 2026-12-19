import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from '../cx';
import styles from './ScrollArea.module.css';

export interface ScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  /** Scroll direction (default vertical). */
  axis?: 'y' | 'x' | 'both';
  /** Soft fade at the scrolling edges (content keeps scrolling under it). */
  fade?: boolean;
  /** Accessible name: makes the region focusable for keyboard scrolling. */
  label?: string;
}

/** Scroll container with the gilded scrollbar and optional edge fades (lists, card grids). */
export const ScrollArea = forwardRef<HTMLDivElement, ScrollAreaProps>(function ScrollArea({ children, axis = 'y', fade = true, label, className, ...rest }, ref) {
  return (
    <div
      ref={ref}
      className={cx(styles.area, styles[axis], fade && styles.fade, className)}
      tabIndex={label ? 0 : undefined}
      role={label ? 'region' : undefined}
      aria-label={label}
      {...rest}
    >
      {children}
    </div>
  );
});
