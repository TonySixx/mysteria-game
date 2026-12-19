import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchContext } from './contextRecovery';

function canvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  document.body.appendChild(c);
  return c;
}

const lose = (c: HTMLCanvasElement) => {
  const event = new Event('webglcontextlost', { cancelable: true });
  c.dispatchEvent(event);
  return event;
};
const restore = (c: HTMLCanvasElement) => c.dispatchEvent(new Event('webglcontextrestored'));

afterEach(() => {
  document.body.replaceChildren();
});

describe('watchContext (context loss → overlay → remount)', () => {
  it('shows the overlay on loss and remounts once on restore', () => {
    const c = canvas();
    const lost = vi.fn();
    const restored = vi.fn();
    const loseContext = vi.fn();
    watchContext(c, loseContext, { lost, restored });

    const event = lose(c);
    expect(event.defaultPrevented).toBe(true);
    expect(lost).toHaveBeenCalledTimes(1);

    restore(c);
    expect(restored).toHaveBeenCalledTimes(1);
    // The retired context is forced lost again so its disposal is silent…
    expect(loseContext).toHaveBeenCalledTimes(1);
    // …and that forced loss (and R3F's own on unmount) does not bring the overlay back.
    lose(c);
    c.remove();
    lose(c);
    restore(c);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(restored).toHaveBeenCalledTimes(1);
  });

  it('ignores the forced loss of a canvas that was unmounted without a restore', () => {
    const c = canvas();
    const lost = vi.fn();
    watchContext(c, () => {}, { lost, restored: () => {} });
    c.remove();
    expect(lose(c).defaultPrevented).toBe(false);
    expect(lost).not.toHaveBeenCalled();
  });

  it('stops listening when detached', () => {
    const c = canvas();
    const lost = vi.fn();
    const stop = watchContext(c, () => {}, { lost, restored: () => {} });
    stop();
    lose(c);
    expect(lost).not.toHaveBeenCalled();
  });

  it('survives a missing WEBGL_lose_context', () => {
    const c = canvas();
    const restored = vi.fn();
    watchContext(
      c,
      () => {
        throw new Error('no extension');
      },
      { lost: () => {}, restored },
    );
    lose(c);
    restore(c);
    expect(restored).toHaveBeenCalledTimes(1);
  });
});
