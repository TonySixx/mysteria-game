import type { Camera, Group } from 'three';

// A fifth of the distance to either board camera clears even a tilted rim over a shield.
const ATTACK_PULL = 0.2;

/**
 * Bring the whole seal forward along the camera rays. Scaling by the remaining distance
 * preserves its projected size and path, including the point of contact. The parent stays
 * at the actual attack pose for effects and shadows.
 */
export function setAttackDepth(visual: Group, camera: Camera, attacking: boolean): void {
  if (!attacking || !visual.parent) {
    visual.position.setScalar(0);
    visual.scale.setScalar(1);
    return;
  }
  camera.getWorldPosition(visual.position);
  visual.parent.worldToLocal(visual.position).multiplyScalar(ATTACK_PULL);
  visual.scale.setScalar(1 - ATTACK_PULL);
}
