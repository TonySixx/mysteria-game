/**
 * Hand fan, computed in CAMERA space so the hand stays glued to the bottom of the screen
 * whatever the aspect ratio (ARCHITECTURE.md §6.3). Units: world units at `distance` in
 * front of the camera; `viewWidth` is the visible width there.
 */
export interface HandSlot {
  x: number;
  y: number;
  /** Roll around the view axis, radians (fan). */
  roll: number;
  /** Small forward offset so overlapping cards never z-fight. */
  z: number;
}

export interface HandLayoutOptions {
  count: number;
  /** Visible width at the hand plane. */
  viewWidth: number;
  cardWidth: number;
  /** Index the pointer is over (spreads neighbours), or null. */
  hovered?: number | null;
  /** Max fan angle across the whole hand. */
  maxFan?: number;
}

export function handLayout({ count, viewWidth, cardWidth, hovered = null, maxFan = 0.42 }: HandLayoutOptions): HandSlot[] {
  if (count <= 0) return [];
  const usable = Math.min(viewWidth * 0.62, cardWidth * 0.82 * count);
  const step = count > 1 ? Math.min(cardWidth * 0.82, usable / (count - 1)) : 0;
  const fan = count > 1 ? Math.min(maxFan, 0.06 * (count - 1)) : 0;
  const slots: HandSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = count > 1 ? i / (count - 1) - 0.5 : 0;
    let x = (i - (count - 1) / 2) * step;
    if (hovered !== null && hovered !== i) x += Math.sign(i - hovered) * cardWidth * 0.28 * Math.max(0, 1 - Math.abs(i - hovered) * 0.35);
    slots.push({ x, y: -t * t * 0.35, roll: -t * fan, z: i * 0.004 });
  }
  return slots;
}
