/**
 * Textures of the battlefield void. The painted ones are bundled WebPs made by
 * tools/blender/board/prepare_textures.py; the small sprites (soft glow, mote) are drawn once
 * on a canvas at runtime, so nothing is fetched from outside the bundle.
 */
import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import voidPlateUrl from '../../assets/textures/board/void-plate.webp';
import nebulaWispsUrl from '../../assets/textures/board/nebula-wisps.webp';

export const VOID_PLATE_URL = voidPlateUrl;
/** 2×2 sheet: magenta, violet / teal, mixed wisps on black (additive). */
export const NEBULA_WISPS_URL = nebulaWispsUrl;
/** Width / height of the plate painting. */
export const VOID_PLATE_ASPECT = 16 / 9;

let glowSprite: Texture | null = null;

/** White radial falloff (premultiplied look on black) for additive glow cards and motes. */
export function getGlowSprite(): Texture {
  if (glowSprite) return glowSprite;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  glowSprite = new CanvasTexture(canvas);
  glowSprite.colorSpace = SRGBColorSpace;
  return glowSprite;
}
