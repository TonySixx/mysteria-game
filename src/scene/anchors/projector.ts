/**
 * Anchor → screen projector for DOM overlays (ARCHITECTURE §6.11): HUD bubbles, tooltips,
 * damage numbers in HTML. The public surface uses plain `{ x, y }` / `{ x, y, z }` objects, so
 * `hud` can call it without importing three.
 *
 * The live camera and canvas size are registered by `AnchorView` (mounted by `CanvasHost`).
 * `onAnchorFrame` listeners run once per rendered frame, after every `useFrame` (camera framing,
 * shake, focus) and after the render, so a projection made in the callback matches the frame
 * on screen. Nothing runs while the canvas is paused.
 */
import { Vector3, type Camera } from 'three';
import type { EntityRef } from '../../domain/entities';
import { anchorPosition } from './anchors';

/** CSS px relative to the canvas element's top-left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** World position (three units, y up). */
export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

interface View {
  camera: Camera;
  /** Canvas size in CSS px. */
  width: number;
  height: number;
}

let view: View | null = null;
const listeners = new Set<() => void>();
const scratch = new Vector3();

/**
 * Screen position of an anchor (`unit:<id>`, `hero:self`, `prop:endTurn`, … or an EntityRef),
 * optionally `lift` world units above it. False when the anchor is unknown, no canvas is live,
 * or the point is behind the camera; off-screen points are still returned.
 */
export function projectAnchor(key: string | EntityRef, out: ScreenPoint, lift = 0): boolean {
  if (!view || !anchorPosition(key, scratch)) return false;
  scratch.y += lift;
  return projectVector(scratch, out);
}

/** Screen position of a world point (same rules as `projectAnchor`). */
export function projectWorld(point: WorldPoint, out: ScreenPoint): boolean {
  if (!view) return false;
  scratch.set(point.x, point.y, point.z);
  return projectVector(scratch, out);
}

/** `anchorPosition` with a plain `{ x, y, z }` out (no three needed). */
export function anchorPoint(key: string | EntityRef, out: WorldPoint): boolean {
  if (!anchorPosition(key, scratch)) return false;
  out.x = scratch.x;
  out.y = scratch.y;
  out.z = scratch.z;
  return true;
}

/** Called once per rendered frame after the camera moved. Returns the unsubscribe function. */
export function onAnchorFrame(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function projectVector(v: Vector3, out: ScreenPoint): boolean {
  if (!view) return false;
  const { camera, width, height } = view;
  v.applyMatrix4(camera.matrixWorldInverse);
  if (v.z >= 0) return false; // behind the camera (view space looks down -z)
  v.applyMatrix4(camera.projectionMatrix);
  out.x = ((v.x + 1) / 2) * width;
  out.y = ((1 - v.y) / 2) * height;
  return true;
}

/** AnchorView: the canvas' camera and size, or null when the canvas unmounts. */
export function setAnchorView(camera: Camera | null, width = 0, height = 0): void {
  view = camera ? { camera, width, height } : null;
}

/** AnchorView: a frame was rendered. */
export function notifyAnchorFrame(): void {
  for (const callback of listeners) callback();
}
