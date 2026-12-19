import { PerspectiveCamera } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3, type PerspectiveCamera as ThreePerspectiveCamera } from 'three';
import { applyLensShift, frameShot, type ShotSpec } from './framing';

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
}

/**
 * Camera of a painted backdrop: the reference shot (fov + Blender lens shift, adapted to the
 * viewport aspect by `frameShot`), a slow idle drift and a gentle pointer parallax. Becomes the
 * default camera while mounted (drei restores the previous one on unmount).
 */
export function BackdropCamera({ shot, position, target, near, far, drift = 0.12, parallax = 0.35, offsetOut }: BackdropCameraProps) {
  const ref = useRef<ThreePerspectiveCamera>(null);
  const pointer = useRef<[number, number]>([0, 0]);
  const smooth = useRef<[number, number]>([0, 0]);
  const look = useRef(new Vector3());

  useEffect(() => {
    if (parallax <= 0) return;
    const onMove = (e: PointerEvent) => {
      pointer.current = [(e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1];
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [parallax]);

  useFrame((state, dt) => {
    const cam = ref.current;
    if (!cam) return;
    const k = 1 - Math.exp(-dt * 2.5);
    smooth.current[0] += (pointer.current[0] - smooth.current[0]) * k;
    smooth.current[1] += (pointer.current[1] - smooth.current[1]) * k;
    const t = state.clock.elapsedTime;
    const dx = Math.sin(t * 0.11) * drift + smooth.current[0] * parallax;
    const dy = Math.sin(t * 0.083 + 1.3) * drift * 0.5 - smooth.current[1] * parallax * 0.5;
    cam.position.set(position[0] + dx, position[1] + dy, position[2]);
    // look at a point shifted by half the offset: mostly translation, a little rotation
    look.current.set(target[0] + dx * 0.5, target[1] + dy * 0.5, target[2]);
    cam.lookAt(look.current);
    const framing = frameShot(shot, state.size.width / Math.max(1, state.size.height));
    cam.fov = framing.fov;
    cam.aspect = state.size.width / Math.max(1, state.size.height);
    cam.updateProjectionMatrix();
    applyLensShift(cam, framing.shiftX, framing.shiftY);
    if (offsetOut) {
      offsetOut.current[0] = (dx * 0.5) / Math.max(1e-3, Math.abs(position[2] - target[2]));
      offsetOut.current[1] = (dy * 0.5) / Math.max(1e-3, Math.abs(position[2] - target[2]));
    }
  });

  return <PerspectiveCamera ref={ref} makeDefault position={[position[0], position[1], position[2]]} fov={shot.fov} near={near} far={far} />;
}
