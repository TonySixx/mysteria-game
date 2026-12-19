import { useThree } from '@react-three/fiber';
import { useLayoutEffect } from 'react';
import type { Camera, Object3D } from 'three';

/** Users per camera, and the scene each camera was added to by this helper. */
const users = new WeakMap<Camera, number>();
const addedTo = new WeakMap<Camera, Object3D>();

/**
 * Puts the default camera into the scene graph while at least one user is mounted, so children
 * portalled into the camera (`createPortal(children, camera)`) render in camera space: HUD-like
 * 3D pieces that stay glued to the screen, camera shake included. Reference-counted; a camera
 * that already has a parent is left where it is and never removed.
 */
export function useCameraInScene(): Camera {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => {
    const count = users.get(camera) ?? 0;
    if (count === 0 && camera.parent === null) {
      scene.add(camera);
      addedTo.set(camera, scene);
    }
    users.set(camera, count + 1);
    return () => {
      const left = Math.max(0, (users.get(camera) ?? 1) - 1);
      users.set(camera, left);
      if (left === 0 && addedTo.get(camera) === scene && camera.parent === scene) {
        scene.remove(camera);
        addedTo.delete(camera);
      }
    };
  }, [camera, scene]);
  return camera;
}
