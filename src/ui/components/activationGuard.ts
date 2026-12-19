/**
 * Protects dialog actions from input meant for whatever opened the dialog: a double click, a
 * fast second Enter or a held (auto-repeating) Enter must not confirm a purchase or a delete.
 * For `armMs` after a dialog opens every click and Enter/Space inside its layer is swallowed;
 * after that, key-repeat Enter/Space still is.
 */
export const activationGuard = {
  /** Unit tests click right after opening, so the delay is off in test mode (tests set it). */
  armMs: import.meta.env?.MODE === 'test' ? 0 : 400,
};

const ACTIVATING_KEYS = new Set(['Enter', ' ', 'Spacebar']);

/** Installs the guard for one opening of the dialog whose layer is `layer`; returns the remover. */
export function guardActivation(layer: Element | null): () => void {
  if (!layer || typeof document === 'undefined') return () => undefined;
  const armedAt = performance.now() + activationGuard.armMs;
  const swallow = (event: Event) => {
    if (!(event.target instanceof Node) || !layer.contains(event.target)) return;
    if (event instanceof KeyboardEvent) {
      if (!ACTIVATING_KEYS.has(event.key)) return;
      if (!event.repeat && performance.now() >= armedAt) return;
    } else if (performance.now() >= armedAt) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener('click', swallow, true);
  document.addEventListener('keydown', swallow, true);
  return () => {
    document.removeEventListener('click', swallow, true);
    document.removeEventListener('keydown', swallow, true);
  };
}
