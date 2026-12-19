/**
 * Tiny procedural textures shared by the board (generated once, no file, no request).
 */
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from 'three';

let glow: DataTexture | null = null;

/** White RGB with a smooth radial alpha falloff (glow halos, blob shadows). */
export function glowTexture(): DataTexture {
  if (glow) return glow;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - d, 2.2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  glow = new DataTexture(data, size, size, RGBAFormat);
  glow.colorSpace = SRGBColorSpace;
  glow.magFilter = LinearFilter;
  glow.minFilter = LinearFilter;
  glow.needsUpdate = true;
  return glow;
}
