import { Vector3, type PerspectiveCamera } from 'three';

/** Lilita One digits stand 0.71 em tall (cap height 704 / 1000 units). */
export const DIGIT_EM = 0.71;
/** Floor for stat digits on screen: 11 CSS px cap height (owner decision for phones). */
export const MIN_DIGIT_PX = 11;
/** Viewports with a side below this (CSS px) turn the digits to face the camera. */
export const SMALL_SCREEN_PX = 500;

const tmp = new Vector3();
const forward = new Vector3();

/** CSS pixels per world unit at `point` (perspective camera, viewport `heightPx` CSS px tall). */
export function pxPerWorldUnit(camera: PerspectiveCamera, heightPx: number, point: Vector3): number {
  camera.getWorldDirection(forward);
  const depth = Math.max(1e-3, tmp.copy(point).sub(camera.position).dot(forward));
  return heightPx / (2 * depth * Math.tan((camera.fov * Math.PI) / 360));
}

/** On-screen digit cap height (CSS px) of text `fontWorld` world units tall (em) facing the camera. */
export function digitCapPx(fontWorld: number, pxPerWorld: number): number {
  return fontWorld * DIGIT_EM * pxPerWorld;
}

/** Extra scale that lifts the digits to `minPx` on screen (1 when they already are). */
export function minTextScale(fontWorld: number, pxPerWorld: number, minPx = MIN_DIGIT_PX): number {
  const cap = digitCapPx(fontWorld, pxPerWorld);
  return cap >= minPx || cap <= 0 ? 1 : minPx / cap;
}

export function isSmallScreen(widthPx: number, heightPx: number): boolean {
  return Math.min(widthPx, heightPx) < SMALL_SCREEN_PX;
}
