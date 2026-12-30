import { Box3, Group, Mesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { overlayGeometry } from '../../../vfx/runtime';
import { computeFraming } from '../../camera/framing';
import { pieceTilt, rowScale, unitPosition } from '../../layout/boardLayout';
import { TOKEN } from '../../layout/dimensions';
import { setAttackDepth } from './attackDepth';

describe('attacking token depth', () => {
  it.each([16 / 9, 0.89, 9 / 16])('clears a shield without shifting or resizing the strike at aspect %f', (aspect) => {
    const framing = computeFraming(aspect);
    const camera = new PerspectiveCamera(framing.fov, aspect);
    camera.position.set(...framing.position);
    camera.lookAt(...framing.target);
    camera.updateMatrixWorld();

    // At impact the attacker is back at board height, leaning over the other row.
    const tilt = pieceTilt('token', 'self', framing.profile);
    const shield = new Mesh(overlayGeometry('shield'));
    shield.rotation.x = tilt.angle;
    shield.position.y = tilt.lift;
    const shieldTop = new Box3().setFromObject(shield, true).max.y;
    const body = new Group();
    const seal = new Group();
    body.add(seal);
    body.position.set(...unitPosition('self', 0, 7));
    body.scale.setScalar(rowScale(7));
    body.position.y = tilt.lift * body.scale.y;
    body.rotation.x = tilt.angle + 0.43;

    setAttackDepth(seal, camera, true);
    for (const z of [-TOKEN.diameter / 2, TOKEN.diameter / 2]) {
      const expected = body.localToWorld(new Vector3(0, 0, z)).project(camera);
      const rim = seal.localToWorld(new Vector3(0, 0, z));
      expect(rim.y).toBeGreaterThan(shieldTop);
      rim.project(camera);
      expect(rim.x).toBeCloseTo(expected.x, 8);
      expect(rim.y).toBeCloseTo(expected.y, 8);
    }

    setAttackDepth(seal, camera, false);
    expect(seal.position.toArray()).toEqual([0, 0, 0]);
    expect(seal.scale.toArray()).toEqual([1, 1, 1]);
  });
});
