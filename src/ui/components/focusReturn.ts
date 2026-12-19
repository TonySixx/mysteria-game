/**
 * Focus return for dialogs. When a dialog's effect runs, React may already have moved focus to
 * an `autoFocus` control inside it, so `document.activeElement` is no longer the opener. A
 * document-level `focusin` log keeps the element focused just before that.
 */
let current: Element | null = null;
let previous: Element | null = null;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'focusin',
    (event) => {
      const target = event.target as Element | null;
      if (target === current) return;
      previous = current;
      current = target;
    },
    true,
  );
}

function usable(el: Element | null, dialog: Element | null): HTMLElement | null {
  if (!(el instanceof HTMLElement) || el === document.body || !el.isConnected) return null;
  return dialog?.contains(el) ? null : el;
}

/** The element to return focus to when `dialog` closes (never one inside the dialog). */
export function openerFor(dialog: Element | null): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return usable(document.activeElement, dialog) ?? usable(previous, dialog);
}

/** Puts focus back on the opener if it is still in the document. */
export function returnFocus(opener: HTMLElement | null): void {
  if (opener?.isConnected) opener.focus({ preventScroll: true });
}
