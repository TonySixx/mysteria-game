/**
 * Imperative card motion for the deck builder, outside React renders (no per-frame state):
 * - `flyCard`: a short ghost flight from the grid tile to the deck list row on add;
 * - mouse drag and drop: grid → deck panel (add) and deck row → collection (remove).
 * Both are decoration on top of click/keyboard actions and are skipped under reduced motion
 * (drag still works, without the flight back).
 */
import { useEffect, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { reducedMotion, sfx } from './feedback';
import styles from './cardMotion.module.css';

function ghost(artUrl: string | undefined, rect: { left: number; top: number; width: number; height: number }, extra?: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = extra ? `${styles.ghost} ${extra}` : styles.ghost;
  el.style.left = `${rect.left}px`;
  el.style.top = `${rect.top}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${rect.height}px`;
  if (artUrl) el.style.backgroundImage = `url("${artUrl.replace(/"/g, '%22')}")`;
  document.body.appendChild(el);
  return el;
}

/** Flies a copy of the card art from `from` to `to` (both viewport rects). */
export function flyCard(from: DOMRect, to: DOMRect, artUrl: string | undefined): void {
  if (reducedMotion() || typeof document === 'undefined') return;
  const size = Math.min(from.width, from.height);
  const start = { left: from.left + (from.width - size) / 2, top: from.top + (from.height - size) / 3, width: size, height: size };
  const el = ghost(artUrl, start);
  const scale = Math.max(0.18, Math.min(1, to.height / size));
  const dx = to.left + to.width * 0.25 - (start.left + size / 2);
  const dy = to.top + to.height / 2 - (start.top + size / 2);
  if (typeof el.animate !== 'function') {
    el.remove();
    return;
  }
  const anim = el.animate(
    [
      { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 0.95 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 40}px) scale(${(1 + scale) / 2}) rotate(-6deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(0deg)`, opacity: 0.2 },
    ],
    { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
  anim.onfinish = () => el.remove();
  anim.oncancel = () => el.remove();
}

// ---------------------------------------------------------------------------------------------
// Drag and drop (mouse / pen; touch uses tap and long-press)

export type DragKind = 'collection' | 'deck';

interface Zone {
  el: HTMLElement;
  accepts: DragKind;
  onDrop: (cardId: number) => void;
}

const zones = new Set<Zone>();
let lastDragEnd = 0;

/** Registers an element as a drop target for one drag kind while mounted. */
export function useDropZone(ref: RefObject<HTMLElement | null>, accepts: DragKind, onDrop: (cardId: number) => void): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const zone: Zone = { el, accepts, onDrop };
    zones.add(zone);
    return () => {
      zones.delete(zone);
    };
  }, [ref, accepts, onDrop]);
}

/** True right after a drag ended (the browser may still send a click to the source). */
export function justDragged(): boolean {
  return performance.now() - lastDragEnd < 250;
}

const zoneAt = (x: number, y: number, kind: DragKind): Zone | null => {
  for (const z of zones) {
    if (z.accepts !== kind) continue;
    const r = z.el.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return z;
  }
  return null;
};

export interface DragStart {
  kind: DragKind;
  cardId: number;
  artUrl: string | undefined;
}

/**
 * Call from `onPointerDown` (mouse / pen) with the dragged tile. Nothing happens until the
 * pointer moves 6 px (so clicks stay clicks); then a ghost follows the pointer and accepting
 * zones light up. Esc cancels.
 */
export function beginCardDrag(event: ReactPointerEvent<Element>, source: HTMLElement, drag: DragStart): void {
  if (event.button !== 0 || event.pointerType === 'touch') return;
  const startX = event.clientX;
  const startY = event.clientY;
  let el: HTMLDivElement | null = null;
  let over: Zone | null = null;
  let size = 0;

  const setOver = (z: Zone | null) => {
    if (z === over) return;
    over?.el.removeAttribute('data-drop-over');
    over = z;
    over?.el.setAttribute('data-drop-over', '');
  };

  const move = (e: PointerEvent) => {
    if (!el) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
      const r = source.getBoundingClientRect();
      size = Math.min(r.width, 140);
      el = ghost(drag.artUrl, { left: 0, top: 0, width: size, height: size * 1.25 }, styles.dragging);
      document.documentElement.classList.add(styles.dragActive);
      for (const z of zones) if (z.accepts === drag.kind) z.el.setAttribute('data-drop-ready', '');
      sfx('card.pickup');
    }
    el.style.transform = `translate(${e.clientX - size / 2}px, ${e.clientY - size * 0.6}px) rotate(-4deg)`;
    setOver(zoneAt(e.clientX, e.clientY, drag.kind));
  };

  const end = (e: PointerEvent, cancelled: boolean) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', key, true);
    if (!el) return;
    lastDragEnd = performance.now();
    const target = cancelled ? null : zoneAt(e.clientX, e.clientY, drag.kind);
    setOver(null);
    for (const z of zones) z.el.removeAttribute('data-drop-ready');
    document.documentElement.classList.remove(styles.dragActive);
    const ghostEl = el;
    el = null;
    if (target) target.onDrop(drag.cardId);
    else sfx('card.dropCancel');
    if (reducedMotion() || typeof ghostEl.animate !== 'function') ghostEl.remove();
    else ghostEl.animate([{ opacity: 1 }, { opacity: 0, transform: `${ghostEl.style.transform} scale(0.6)` }], { duration: 160 }).onfinish = () => ghostEl.remove();
  };
  const up = (e: PointerEvent) => end(e, false);
  const cancel = (e: PointerEvent) => end(e, true);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && el) {
      e.stopPropagation();
      end(new PointerEvent('pointercancel'), true);
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
}
