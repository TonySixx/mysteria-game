import { Object3D } from 'three';
import { expect, it } from 'vitest';
import { fitRibbonName } from './backdropRuntime';

it('fits measured text between the folds without clipping long names or shrinking subsequent cards', () => {
  const bounds = new Float32Array([-1.5, -0.1, 1.5, 0.1]);
  const label = Object.assign(new Object3D(), { textRenderInfo: { blockBounds: bounds } });
  fitRibbonName(label);
  expect(label.scale.x * 3).toBeCloseTo(1.1);
  expect(label.scale.y).toBe(label.scale.x);
  fitRibbonName(label);
  expect(label.scale.x * 3).toBeCloseTo(1.1);
  bounds.set([-0.4, -0.1, 0.4, 0.1]);
  fitRibbonName(label);
  expect(label.scale.toArray()).toEqual([1, 1, 1]);
});
