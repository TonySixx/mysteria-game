import { PlaneGeometry, type Object3D } from 'three';
import type { ModelInstance } from '../../assets/useModel';

/** Art window of the showcase pieces.card.hand.* (width / height; no rules plate, 18bb485). */
export const HAND_ART_ASPECT = 1.336 / 1.351;
/** Card body height of the showcase hand model (CARD.height × 0.94 = 1.5 × 1.974, model units). */
export const CARD_MODEL_H = 1.974;

/** Own hand card: the back is never seen; everything draws in the hand band. */
export function prepareHandModel(model: ModelInstance, renderOrder: number): void {
  model.scene.traverse((o: Object3D) => {
    if (o.name === 'card__back') o.visible = false;
    o.renderOrder = renderOrder;
  });
}

let plane: PlaneGeometry | null = null;
/** 1 × 1 plane facing +Z (pointer columns of the hand). Shared, never disposed. */
export function unitPlane(): PlaneGeometry {
  plane ??= new PlaneGeometry(1, 1);
  return plane;
}
