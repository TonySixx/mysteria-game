/**
 * Responsive framing of a painted-backdrop scene. The reference shot (menu.png / pack-opening.png)
 * is 16:9 with an off-axis lens shift; other aspects keep the focus point and horizon where the
 * reference has them, widen the view on portrait screens and cover-fit the sky plate.
 */
import type { PerspectiveCamera } from 'three';

export interface ShotSpec {
  /** Vertical field of view (degrees) at the reference aspect. */
  fov: number;
  /** Lens shift in frame heights (Blender sensor_fit VERTICAL convention). */
  shift: readonly [number, number];
  referenceAspect: number;
  /** Half-width (world units, at the focus distance) that must stay visible on narrow screens. */
  minHalfWidth: number;
  /** Distance from the camera to the focus point. */
  focusDistance: number;
}

export interface Framing {
  fov: number;
  shiftX: number;
  shiftY: number;
}

const DEG = Math.PI / 180;

/**
 * Framing for a viewport `aspect` (width / height). Landscape keeps the reference fov and
 * shift (wider screens just see more of the scene); below the reference aspect the horizontal
 * shift fades out and the fov grows until `minHalfWidth` fits.
 */
export function frameShot(spec: ShotSpec, aspect: number): Framing {
  const a = Math.max(0.3, aspect);
  if (a >= spec.referenceAspect) return { fov: spec.fov, shiftX: spec.shift[0], shiftY: spec.shift[1] };
  // 0 at the reference aspect, 1 at square and narrower.
  const t = Math.min(1, (spec.referenceAspect - a) / (spec.referenceAspect - 1));
  const shiftX = spec.shift[0] * (1 - t);
  const halfH = Math.tan((spec.fov * DEG) / 2) * spec.focusDistance;
  // Horizontal half-width the reference shows on its narrower side of the focus point.
  const needHalfW = Math.min(spec.minHalfWidth, halfH * spec.referenceAspect);
  const halfW = halfH * a;
  const fov = halfW >= needHalfW ? spec.fov : (2 * Math.atan(needHalfW / a / spec.focusDistance)) / DEG;
  return { fov: Math.min(fov, 75), shiftX, shiftY: spec.shift[1] * (1 - 0.5 * t) };
}

/**
 * Applies a Blender-style lens shift (frame heights) to an up-to-date projection matrix.
 * Call after `camera.updateProjectionMatrix()`.
 */
export function applyLensShift(camera: PerspectiveCamera, shiftX: number, shiftY: number): void {
  const e = camera.projectionMatrix.elements;
  e[8] = 2 * shiftX / camera.aspect;
  e[9] = 2 * shiftY;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/**
 * UV transform that cover-fits a sky plate painted for `plateAspect` into a viewport of
 * `aspect`, keeping `anchor` (plate UV, origin bottom-left) fixed: returns [scaleX, scaleY]
 * for `uv = anchor + (screenUv − anchor) · scale`.
 */
export function coverScale(plateAspect: number, aspect: number): [number, number] {
  return aspect >= plateAspect ? [1, plateAspect / aspect] : [aspect / plateAspect, 1];
}
