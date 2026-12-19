import { Vector3, type Camera, type Matrix4 } from 'three';

const a = new Vector3();
const b = new Vector3();

/**
 * Props lying at the frame's right edge are sheared by the perspective: their depth lines lean
 * outward on screen, while battlefield.png paints the decks and the End Turn plaque level and
 * upright. Turning a prop (yaw) would tilt its width lines instead (x lines are level on screen
 * because the match camera never yaws), so the prop's depth axis is sheared along x instead
 * (x += s·z, written into `out`): seen from `camera`, a depth line through `at` then runs
 * vertically on screen, width lines stay level, and the prop still lies flat on the table.
 * Edges that run exactly along the pixel rows and columns also stay crisp (no stair-stepping).
 */
export function deskewMatrix(camera: Camera, at: Vector3, out: Matrix4): Matrix4 {
  const lean = (s: number) => {
    a.set(at.x - s * 0.5, at.y, at.z - 0.5).project(camera);
    b.set(at.x + s * 0.5, at.y, at.z + 0.5).project(camera);
    return (b.x - a.x) / Math.max(1e-6, Math.abs(b.y - a.y));
  };
  let s = 0;
  for (let i = 0; i < 3; i += 1) {
    const f = lean(s);
    const slope = (lean(s + 0.05) - f) / 0.05;
    if (Math.abs(slope) < 1e-6) break;
    s = Math.max(-0.6, Math.min(0.6, s - f / slope));
  }
  return out.set(1, 0, s, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
}
