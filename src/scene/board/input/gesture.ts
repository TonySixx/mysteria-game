/**
 * Pure gesture rules shared by BoardInput (unit-tested): thresholds, touch aiming offset and
 * snapping, proxy → machine target mapping.
 */
import type { TargetRef } from '../../../domain/entities';
import type { Pointable } from '../../../match/interaction/machine';
import type { InspectTarget } from '../boardUi';
import type { ProxyTarget } from './proxies';

export type PointerKind = 'mouse' | 'touch' | 'pen';

/** Movement (CSS px) after which a press becomes a drag. Touch is coarser. */
export const DRAG_THRESHOLD_PX: Record<PointerKind, number> = { mouse: 6, pen: 8, touch: 12 };
/** Long-press on touch opens the inspect view (ARCHITECTURE §5). */
export const LONG_PRESS_MS = 400;
/** Mouse hover on a board entity opens the inspect view after this delay. */
export const HOVER_INSPECT_MS = 350;
/** Touch aiming: the arrow tip sits this far above the finger so it never hides the target. */
export const TOUCH_AIM_OFFSET_PX = 60;
/** Touch aiming: snap to the nearest valid target within this radius (CSS px). */
export const TOUCH_SNAP_PX = 80;
/** Mouse aiming: small magnet so near-misses on a token edge still count. */
export const MOUSE_SNAP_PX = 18;
/** Cards released below this NDC y (the hand strip) are not played. */
export const HAND_LINE_NDC = -0.58;

export function dragThreshold(kind: PointerKind): number {
  return DRAG_THRESHOLD_PX[kind];
}

export function movedBeyond(kind: PointerKind, dx: number, dy: number): boolean {
  const t = dragThreshold(kind);
  return dx * dx + dy * dy > t * t;
}

/** Proxy hit → what the interaction machine calls a pointable (null for props). */
export function toPointable(t: ProxyTarget | null | undefined): Pointable | null {
  if (!t) return null;
  switch (t.kind) {
    case 'hand':
      return { kind: 'hand', id: t.id };
    case 'unit':
      return { kind: 'unit', side: t.side, id: t.id };
    case 'hero':
      return { kind: 'hero', side: t.side };
    default:
      return null;
  }
}

/** Proxy hit → inspectable entity (null for props). */
export function toInspectTarget(t: ProxyTarget | null | undefined): InspectTarget | null {
  if (!t) return null;
  switch (t.kind) {
    case 'hand':
    case 'unit':
    case 'hero':
    case 'heroPower':
    case 'secret':
      return t;
    default:
      return null;
  }
}

export interface ScreenTarget {
  ref: TargetRef;
  x: number;
  y: number;
}

/** Nearest candidate to (x, y) within `radius` px, or null. */
export function nearestTarget(candidates: readonly ScreenTarget[], x: number, y: number, radius: number): TargetRef | null {
  let best: TargetRef | null = null;
  let bestD = radius * radius;
  for (const c of candidates) {
    const d = (c.x - x) * (c.x - x) + (c.y - y) * (c.y - y);
    if (d <= bestD) {
      bestD = d;
      best = c.ref;
    }
  }
  return best;
}

/** Aim point in CSS px for a pointer kind (touch aims above the finger). */
export function aimPointPx(kind: PointerKind, x: number, y: number): { x: number; y: number } {
  return kind === 'touch' ? { x, y: y - TOUCH_AIM_OFFSET_PX } : { x, y };
}

export function snapRadius(kind: PointerKind): number {
  return kind === 'touch' ? TOUCH_SNAP_PX : MOUSE_SNAP_PX;
}
