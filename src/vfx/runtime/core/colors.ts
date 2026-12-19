import { Color } from 'three';

const cache = new Map<string, Color>();

/**
 * Linear-space colour for a `#RRGGBB` string, cached (effects resolve the same few dozen
 * colours over and over). The returned object is shared: copy it, never mutate it.
 */
export function linearColor(hex: string): Color {
  let c = cache.get(hex);
  if (!c) {
    c = new Color(hex);
    cache.set(hex, c);
  }
  return c;
}
