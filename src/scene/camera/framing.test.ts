import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BOARD, HERO } from '../layout/dimensions';
import { computeFraming } from './framing';

function project(aspect: number, points: Array<[number, number, number]>) {
  const f = computeFraming(aspect);
  const cam = new PerspectiveCamera(f.fov, aspect, 0.1, 500);
  cam.position.set(...f.position);
  cam.lookAt(new Vector3(...f.target));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return points.map((p) => new Vector3(...p).project(cam));
}

const corners = (w: number, d: number): Array<[number, number, number]> => [
  [-w, 0, -d],
  [w, 0, -d],
  [-w, 0, d],
  [w, 0, d],
];

describe('camera framing', () => {
  it.each([16 / 9, 21 / 9, 32 / 9, 4 / 3, 16 / 10])('keeps the whole battlefield on screen at aspect %f', (aspect) => {
    for (const p of project(aspect, corners(8.6, HERO.z + 1.1))) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it('uses the portrait profile on tall screens and still fits a full row of 7', () => {
    expect(computeFraming(9 / 19.5).profile).toBe('portrait');
    const rowHalf = (BOARD.slotPitch * 6) / 2 + 0.8;
    for (const p of project(9 / 19.5, corners(rowHalf, HERO.z + 1.1))) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it('leaves the bottom of the screen for the hand', () => {
    const [nearHero] = project(16 / 9, [[0, 0, HERO.z + 1.1]]);
    expect(nearHero.y).toBeGreaterThan(-0.95);
  });
});
