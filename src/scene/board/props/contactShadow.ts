import { DataTexture, LinearFilter, MeshBasicMaterial } from 'three';

/** Soft edge around the actual footprint. A radial blob is hidden almost entirely
 * inside a flat prop. Both decks share one map, independent of stack height. */
export function contactShadow(shape: 'deck' | 'hex') {
  const size = 96;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // The quad extends 40% beyond the base on each side (relative to its radius).
      const u = Math.abs((x + 0.5) * 2 / size - 1) * 1.4;
      const v = Math.abs((y + 0.5) * 2 / size - 1) * 1.4;
      const d = shape === 'hex'
        ? Math.max(v, u + v * 0.5) - 1
        : Math.hypot(Math.max(0, u - 0.9), Math.max(0, v - 0.9)) - 0.1;
      const alpha = Math.exp(-Math.max(0, d + 0.05) * 11);
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * alpha);
    }
  }
  const map = new DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return new MeshBasicMaterial({ map, color: '#100922', transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false });
}
