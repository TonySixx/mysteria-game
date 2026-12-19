import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { computeFraming } from '../camera/framing';
import { heroRef, unitRef } from '../../domain/entities';
import { heroPosition } from '../layout/boardLayout';
import { clearAnchors, registerAnchor } from './anchors';
import { anchorPoint, notifyAnchorFrame, onAnchorFrame, projectAnchor, projectWorld, setAnchorView } from './projector';

function matchCamera(width: number, height: number): PerspectiveCamera {
  const f = computeFraming(width / height);
  const camera = new PerspectiveCamera(f.fov, width / height, 0.5, 200);
  camera.position.set(...f.position);
  camera.lookAt(...f.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

afterEach(() => {
  setAnchorView(null);
  clearAnchors();
});

describe('anchor projector', () => {
  it('is false without a live canvas', () => {
    expect(projectAnchor('hero:self', { x: 0, y: 0 })).toBe(false);
  });

  it('projects anchors to CSS px of the canvas (match camera, 16:9)', () => {
    setAnchorView(matchCamera(1920, 1080), 1920, 1080);
    const self = { x: 0, y: 0 };
    const opponent = { x: 0, y: 0 };
    expect(projectAnchor(heroRef('self'), self)).toBe(true);
    expect(projectAnchor('hero:opponent', opponent)).toBe(true);
    // Heroes sit on the centre line, own hero low, opponent high.
    expect(self.x).toBeCloseTo(960, 0);
    expect(opponent.x).toBeCloseTo(960, 0);
    expect(self.y).toBeGreaterThan(700);
    expect(opponent.y).toBeLessThan(250);
    // Lift moves the point up the screen.
    const lifted = { x: 0, y: 0 };
    projectAnchor('hero:self', lifted, 1);
    expect(lifted.y).toBeLessThan(self.y);
  });

  it('follows registered objects and accepts plain world points', () => {
    setAnchorView(matchCamera(1280, 720), 1280, 720);
    const object = new Object3D();
    object.position.set(3, 0, 1.5);
    object.updateMatrixWorld();
    registerAnchor('unit:7', object);
    const p = { x: 0, y: 0, z: 0 };
    expect(anchorPoint(unitRef('self', '7'), p)).toBe(true);
    expect(p).toEqual({ x: 3, y: 0, z: 1.5 });
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    expect(projectAnchor('unit:7', a)).toBe(true);
    expect(projectWorld(p, b)).toBe(true);
    expect(a).toEqual(b);
    expect(a.x).toBeGreaterThan(640);
  });

  it('rejects points behind the camera and unknown anchors', () => {
    const camera = matchCamera(1920, 1080);
    setAnchorView(camera, 1920, 1080);
    const forward = camera.getWorldDirection(new Vector3());
    const behind = camera.position.clone().addScaledVector(forward, -2);
    expect(projectWorld(behind, { x: 0, y: 0 })).toBe(false);
    expect(projectAnchor('unit:unknown', { x: 0, y: 0 })).toBe(false);
    const [hx, , hz] = heroPosition('self');
    expect(projectWorld({ x: hx, y: 0, z: hz }, { x: 0, y: 0 })).toBe(true);
  });

  it('notifies frame listeners until unsubscribed', () => {
    let calls = 0;
    const off = onAnchorFrame(() => calls++);
    notifyAnchorFrame();
    notifyAnchorFrame();
    off();
    notifyAnchorFrame();
    expect(calls).toBe(2);
  });
});
