import { useEffect, useId, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import { IconButton } from './IconButton';
import { openerFor, returnFocus } from './focusReturn';
import styles from './Drawer.module.css';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Edge it slides from (right: filters, friends; bottom: phone sheets). */
  side?: 'right' | 'left' | 'bottom';
  /** Side drawers: width (CSS length, e.g. '420px' or 'min(90vw, 30rem)'). */
  width?: string;
  className?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A touch drag towards the closing edge closes the drawer past this share of its size. */
const SWIPE_CLOSE = 0.3;

/**
 * Swipe to close on touch: side drawers anywhere (vertical scrolling stays native through
 * touch-action), the bottom sheet by its head. The panel follows the finger via a CSS transform.
 */
function useSwipeToClose(side: NonNullable<DrawerProps['side']>, close: () => void) {
  const drag = useRef<{ id: number; x: number; y: number; t: number; d: number } | null>(null);
  const distance = (e: ReactPointerEvent<HTMLElement>) => {
    const start = drag.current!;
    return side === 'right' ? e.clientX - start.x : side === 'left' ? start.x - e.clientX : e.clientY - start.y;
  };
  const panelOf = (e: ReactPointerEvent<HTMLElement>) => e.currentTarget.closest<HTMLElement>('[role=dialog]');
  return {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (e.pointerType !== 'touch' || document.documentElement.dataset.motion === 'reduce') return;
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), d: 0 };
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const start = drag.current;
      const panel = panelOf(e);
      if (!start || start.id !== e.pointerId || !panel) return;
      const d = Math.max(0, distance(e));
      start.d = d;
      panel.style.transition = 'none';
      panel.style.transform = side === 'bottom' ? `translateY(${d}px)` : `translateX(${side === 'right' ? d : -d}px)`;
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const start = drag.current;
      const panel = panelOf(e);
      drag.current = null;
      if (!start || !panel) return;
      const size = side === 'bottom' ? panel.offsetHeight : panel.offsetWidth;
      const speed = start.d / Math.max(1, performance.now() - start.t);
      panel.style.transition = '';
      panel.style.transform = '';
      if (start.d > size * SWIPE_CLOSE || (start.d > 24 && speed > 0.6)) close();
    },
    onPointerCancel(e: ReactPointerEvent<HTMLElement>) {
      drag.current = null;
      const panel = panelOf(e);
      if (panel) {
        panel.style.transition = '';
        panel.style.transform = '';
      }
    },
  };
}

/** Side sheet over a scrim (filters, friends list, in-match menu on phones). Modal: focus trapped, Esc closes, swipe closes on touch. */
export function Drawer({ open, onClose, title, children, side = 'right', width, className }: DrawerProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = openerFor(ref.current);
    playUiSound(UI_SOUNDS.panelOpen);
    const panel = ref.current;
    const raf = requestAnimationFrame(() => (panel?.querySelector<HTMLElement>(FOCUSABLE) ?? panel)?.focus({ preventScroll: true }));
    const onKey = (e: KeyboardEvent) => {
      if (!panel) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab') {
        const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      playUiSound(UI_SOUNDS.panelClose);
      returnFocus(opener);
    };
  }, [open]);

  const swipe = useSwipeToClose(side, () => close.current());

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.layer}>
      <div className={styles.scrim} aria-hidden="true" onClick={() => close.current()} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx(styles.drawer, styles[side], className)}
        style={width && side !== 'bottom' ? ({ '--drawer-w': width } as CSSProperties) : undefined}
        {...(side === 'bottom' ? {} : swipe)}
      >
        {side === 'bottom' && <span className={styles.grip} aria-hidden="true" />}
        <div className={styles.head} {...(side === 'bottom' ? swipe : {})}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <IconButton icon="close" label="Close" size="sm" sound={UI_SOUNDS.click} onClick={() => close.current()} />
        </div>
        <div className={styles.body}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
