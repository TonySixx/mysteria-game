import { PerspectiveCamera } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera as ThreePerspectiveCamera } from 'three';
import { poseBackdropCamera, writePair } from './backdropRuntime';
import type { ShotSpec } from './framing';

export interface BackdropCameraProps {
  shot: ShotSpec;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  near: number;
  far: number;
  /** Idle drift amplitude (m) and pointer parallax amplitude (m); 0 = static (reduced motion, stills). */
  drift?: number;
  parallax?: number;
  /** Receives the current camera offset in [-1, 1] units each frame (sky parallax). */
  offsetOut?: { current: [number, number] };
  /** Dolly toward the target, 0..1 (read every frame; e.g. the legendary push-in). */
  push?: { current: number };
  /** Re-aim at `focusPoint` and dolly toward it, 0..1 (read every frame). */
  focus?: { current: number };
  focusPoint?: readonly [number, number, number];
}

/**
 * Camera of a painted backdrop: the reference shot (fov + Blender lens shift, adapted to the
 * viewport aspect by `frameShot`), a slow idle drift and a gentle pointer parallax. Becomes the
 * default camera while mounted (drei restores the previous one on unmount).
 */
export function BackdropCamera({ shot, position, target, near, far, drift = 0.12, parallax = 0.35, offsetOut, push, focus, focusPoint }: BackdropCameraProps) {
  const ref = useRef<ThreePerspectiveCamera>(null);
  const pointer = useRef<[number, number]>([0, 0]);
  const smooth = useRef<[number, number]>([0, 0]);

  useEffect(() => {
    if (parallax <= 0) return;
    const onMove = (e: PointerEvent) => writePair(pointer, (e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [parallax]);

  useFrame((state, dt) => {
    const cam = ref.current;
    if (!cam) return;
    const k = 1 - Math.exp(-dt * 2.5);
    const sx = smooth.current[0] + (pointer.current[0] - smooth.current[0]) * k;
    const sy = smooth.current[1] + (pointer.current[1] - smooth.current[1]) * k;
    writePair(smooth, sx, sy);
    const t = state.clock.elapsedTime;
    const dx = Math.sin(t * 0.11) * drift + sx * parallax;
    const dy = Math.sin(t * 0.083 + 1.3) * drift * 0.5 - sy * parallax * 0.5;
    poseBackdropCamera(cam, { shot, position, target, dx, dy, push: push?.current ?? 0, focus: focus?.current ?? 0, focusPoint, width: state.size.width, height: state.size.height });
    if (offsetOut) {
      const dist = Math.max(1e-3, Math.abs(position[2] - target[2]));
      writePair(offsetOut, (dx * 0.5) / dist, (dy * 0.5) / dist);
    }
  });

  return <PerspectiveCamera ref={ref} makeDefault position={[position[0], position[1], position[2]]} fov={shot.fov} near={near} far={far} />;
}
