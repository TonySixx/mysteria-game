import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import { IconButton } from './IconButton';
import { Panel } from './Panel';
import { TitleBanner } from './TitleBanner';
import { guardActivation } from './activationGuard';
import { openerFor, returnFocus } from './focusReturn';
import styles from './Modal.module.css';

export interface ModalProps {
  open: boolean;
  /** Called on Esc, the close button or a click on the scrim (when `dismissible`). */
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Buttons row at the bottom (right-aligned on desktop, stacked on phones). */
  actions?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** false = no close button, Esc or scrim dismissal (blocking prompts such as the legal gate). */
  dismissible?: boolean;
  /** Element focused on open (default: first focusable in the body, else the dialog). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Accessible description (id of an element inside, or text is taken from children). */
  describedBy?: string;
  className?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let openCount = 0;

/**
 * Accessible dialog over a dimmed scrim: focus trapped inside, Esc closes, focus returns to the
 * opener, page scroll locked, `aria-modal`. Rendered into document.body (z-order `modal`).
 */
export function Modal({ open, onClose, title, children, actions, size = 'md', dismissible = true, initialFocusRef, describedBy, className }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  const initialFocus = useRef(initialFocusRef);
  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
    initialFocus.current = initialFocusRef;
  }, [onClose, dismissible, initialFocusRef]);

  // One run per opening (a dismissible change, e.g. while busy, must not "close and reopen").
  useEffect(() => {
    if (!open) return;
    const opener = openerFor(dialogRef.current);
    openCount += 1;
    document.documentElement.classList.add('v2-modal-open');
    playUiSound(UI_SOUNDS.panelOpen);
    const dialog = dialogRef.current;
    const unguard = guardActivation(dialog?.parentElement ?? null);
    const focusFirst = () => {
      const preferred = initialFocus.current?.current;
      if (dialog && dialog.contains(document.activeElement) && !preferred) return; // autoFocus inside wins
      const target = preferred ?? dialog?.querySelector(`.${styles.body}`)?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog?.querySelector<HTMLElement>(FOCUSABLE) ?? dialog;
      target?.focus({ preventScroll: true });
    };
    const raf = requestAnimationFrame(focusFirst);

    const onKey = (event: KeyboardEvent) => {
      if (!dialog) return;
      if (event.key === 'Escape' && dismissibleRef.current) {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      unguard();
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      openCount -= 1;
      if (openCount <= 0) document.documentElement.classList.remove('v2-modal-open');
      playUiSound(UI_SOUNDS.panelClose);
      returnFocus(opener);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className={styles.layer}>
      <div className={styles.scrim} aria-hidden="true" onClick={dismissible ? () => onCloseRef.current() : undefined} />
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={describedBy} tabIndex={-1} className={cx(styles.dialog, styles[size], className)}>
        <Panel variant="ornate" padding="none" as="div" className={styles.panel}>
          <div className={styles.head}>
            <TitleBanner as="h2" size="sm" id={titleId}>
              {title}
            </TitleBanner>
          </div>
          {dismissible && (
            <IconButton className={styles.close} icon="close" label="Close" size="sm" sound={UI_SOUNDS.click} onClick={() => onCloseRef.current()} />
          )}
          <div className={styles.body}>{children}</div>
          {actions && <div className={styles.actions}>{actions}</div>}
        </Panel>
      </div>
    </div>,
    document.body,
  );
}
