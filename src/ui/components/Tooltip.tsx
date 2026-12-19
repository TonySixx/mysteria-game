import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import styles from './Tooltip.module.css';

export interface TooltipProps {
  content: ReactNode;
  /** One focusable element (button, link); it gets aria-describedby. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  placement?: 'top' | 'bottom';
  /** Hover delay in ms (touch: long-press 450 ms). */
  delay?: number;
}

/**
 * Small gilded label shown on hover, keyboard focus or long-press. Content is a description,
 * never the only way to reach information or actions.
 */
export function Tooltip({ content, children, placement = 'top', delay = 350 }: TooltipProps) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement | null>(null);
  const tip = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; side: 'top' | 'bottom' } | null>(null);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const show = useCallback((after: number) => {
    clear();
    timer.current = setTimeout(() => setOpen(true), after);
  }, []);
  const hide = useCallback(() => {
    clear();
    setOpen(false);
    setPos(null);
  }, []);

  useEffect(() => () => clear(), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [open, hide]);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return;
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const margin = 8;
    let side = placement;
    if (side === 'top' && a.top - t.height - margin < 4) side = 'bottom';
    if (side === 'bottom' && a.bottom + t.height + margin > window.innerHeight - 4) side = 'top';
    const left = Math.min(window.innerWidth - t.width - 6, Math.max(6, a.left + a.width / 2 - t.width / 2));
    const top = side === 'top' ? a.top - t.height - margin : a.bottom + margin;
    setPos({ left, top, side });
  }, [open, placement]);

  if (!isValidElement(children)) return children;
  const child = cloneElement(children, { 'aria-describedby': open ? id : (children.props['aria-describedby'] as string | undefined) });

  return (
    <>
      <span
        ref={anchor}
        className={styles.anchor}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show(delay)}
        onPointerLeave={hide}
        onPointerDown={(e) => e.pointerType !== 'mouse' && show(450)}
        onPointerUp={(e) => {
          if (e.pointerType === 'mouse') return;
          clear();
          setTimeout(hide, 1500);
        }}
        onFocus={(e) => (e.target as HTMLElement).matches?.(':focus-visible') && show(0)}
        onBlur={hide}
      >
        {child}
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div ref={tip} id={id} role="tooltip" className={cx(styles.tip, pos && styles[pos.side])} style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}>
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
