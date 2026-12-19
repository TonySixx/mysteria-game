import { CanvasTexture, type Texture } from 'three';

/** Size of an image scaled down to fit `max` on its long side (never up). */
export function fitSize(width: number, height: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const made = new WeakMap<Texture, Map<number, Texture>>();

/**
 * `texture` redrawn at most `max` px on its long side (low tier: the GLB card faces are 666×1024
 * WebP, a quarter of the GPU memory at 333×512). Same sampling and colour state as the source, so
 * the material looks the same, only softer. One copy per source and size; returns the source when
 * it is already small enough or there is no image or 2D canvas to draw with.
 */
export function downscaleTexture(texture: Texture, max: number): Texture {
  const image = texture.image as (CanvasImageSource & { width: number; height: number }) | null | undefined;
  if (!image || !(image.width > 0) || Math.max(image.width, image.height) <= max) return texture;
  const sizes = made.get(texture) ?? new Map<number, Texture>();
  const known = sizes.get(max);
  if (known) return known;
  const { width, height } = fitSize(image.width, image.height, max);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return texture;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  const small = new CanvasTexture(canvas);
  small.name = `${texture.name}@${max}`;
  small.colorSpace = texture.colorSpace;
  small.flipY = texture.flipY;
  small.wrapS = texture.wrapS;
  small.wrapT = texture.wrapT;
  small.magFilter = texture.magFilter;
  small.minFilter = texture.minFilter;
  small.anisotropy = texture.anisotropy;
  small.generateMipmaps = texture.generateMipmaps;
  small.offset.copy(texture.offset);
  small.repeat.copy(texture.repeat);
  small.rotation = texture.rotation;
  small.center.copy(texture.center);
  small.channel = texture.channel;
  sizes.set(max, small);
  made.set(texture, sizes);
  return small;
}
