import { Box3, type Mesh, type Object3D } from 'three';
import { HERO } from '../../layout/dimensions';

/**
 * Scale that fits the hero model's ring to `HERO.diameter` (1.62 since the layout re-fit). The GLB
 * was authored at 1.76; measuring its frame keeps the fit right once it is rebuilt at 1.62.
 */
export function heroModelFit(frame: Object3D | undefined, target = HERO.diameter): number {
  if (!frame) return 1;
  const box = new Box3();
  frame.traverse((o) => {
    const g = (o as Mesh).geometry;
    if (!g) return;
    if (!g.boundingBox) g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox);
  });
  const diameter = box.isEmpty() ? 0 : box.max.x - box.min.x;
  return diameter > 0.5 ? Math.min(1.25, Math.max(0.75, target / diameter)) : 1;
}
