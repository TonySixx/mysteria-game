/**
 * WebGL context loss / restore for the ONE canvas (CanvasHost). Pure DOM logic, unit-tested.
 *
 * - Loss of the live canvas: `preventDefault()` (lets the browser restore it) → `lost()`.
 * - Restore: the canvas is retired. Its renderer's GPU handles belong to the pre-loss context,
 *   so CanvasHost remounts a fresh canvas (`restored()`). The retired context is forced lost
 *   again first, so the old renderer's later disposal (R3F disposes 500 ms after unmount) and
 *   texture dispose events are silent no-ops instead of "object does not belong to this
 *   context" warnings.
 * - Loss events of a retired or detached canvas (R3F's own forced loss on unmount) are ignored,
 *   so the "Restoring graphics…" overlay cannot get stuck.
 */
export interface ContextRecoveryHandlers {
  lost: () => void;
  restored: () => void;
}

export function watchContext(canvas: HTMLCanvasElement, loseContext: () => void, handlers: ContextRecoveryHandlers): () => void {
  let retired = false;
  const onLost = (event: Event) => {
    if (retired || !canvas.isConnected) return;
    event.preventDefault(); // allow the browser to restore the context
    handlers.lost();
  };
  const onRestored = () => {
    if (retired) return;
    retired = true;
    try {
      loseContext();
    } catch {
      // extension unavailable: the old renderer's disposal only logs warnings
    }
    handlers.restored();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return () => {
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
  };
}
