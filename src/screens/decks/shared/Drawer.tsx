/**
 * TEMPORARY STAND-IN for WP-UI's Drawer / side sheet (requested 2026-12-19). A slide-over panel
 * with a scrim: focus moves in and is trapped, Esc and the scrim close it, focus returns to the
 * opener, swipe towards the edge closes it on touch, reduced motion = no slide.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '../../../ui/components/IconButton';
import { cx } from '../../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../../ui/sound';
import styles from './Drawer.module.css';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  side?: 'right' | 'left';
  /** Footer row (stays visible). */
  footer?: ReactNode;
  className?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Drawer({ open, onClose, title, children, side = 'right', footer, className }: DrawerProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    playUiSound(UI_SOUNDS.panelOpen);
    const el = panel.current;
    const raf = requestAnimationFrame(() => (el?.querySelector<HTMLElement>(`.${styles.body} ${FOCUSABLE}`) ?? el)?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => {
      if (!el) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      playUiSound(UI_SOUNDS.panelClose);
      opener?.focus?.({ preventScroll: true });
    };
  }, [open]);

  // Swipe towards the edge to close (touch).
  const swipe = useRef<{ x: number; y: number } | null>(null);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.layer}>
      <div className={styles.scrim} aria-hidden="true" onClick={() => close.current()} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(styles.panel, styles[side], className)}
        onTouchStart={(e) => {
          const t = e.touches[0];
          swipe.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const start = swipe.current;
          const t = e.changedTouches[0];
          swipe.current = null;
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(t.clientY - start.y) * 1.5 && (side === 'right' ? dx > 0 : dx < 0)) close.current();
        }}
      >
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <IconButton icon="close" label="Close" size="sm" onClick={() => close.current()} />
        </div>
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
