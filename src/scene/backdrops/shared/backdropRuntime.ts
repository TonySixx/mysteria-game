/**
 * Per-frame mutations of backdrop three.js objects, kept out of the React components (three
 * objects are mutable by design; the React compiler lint forbids mutating hook values inline).
 */
import { SRGBColorSpace, Vector3, type Color, type Material, type Mesh, type MeshBasicMaterial, type Object3D, type PerspectiveCamera, type Quaternion, type Texture } from 'three';
import type { BackdropUniforms } from './backdropMaterials';
import { applyLensShift, frameShot, type ShotSpec } from './framing';

export function tickUniforms(u: BackdropUniforms, time: number, motion: number): void {
  u.uTime.value = time;
  u.uMotion.value = motion;
}

export function setUniform<T>(u: { value: T }, value: T): void {
  u.value = value;
}

export function setVec2Uniform(u: { value: { set(x: number, y: number): unknown } }, x: number, y: number): void {
  u.value.set(x, y);
}

export function markSrgb(texture: Texture): Texture {
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function setMaterialMap(material: MeshBasicMaterial, map: Texture | null, fallback: Color | string): void {
  material.map = map;
  material.color.set(map ? '#ffffff' : fallback);
  material.needsUpdate = true;
}

export function writePair(target: { current: [number, number] }, x: number, y: number): void {
  target.current[0] = x;
  target.current[1] = y;
}

export function setPosition(obj: Object3D, x: number, y: number, z: number): void {
  obj.position.set(x, y, z);
}

/** Puts `material` on the card-back face (`card__back` / slot `M_CardBack`) of a card instance. */
export function setBackMaterial(root: Object3D, material: Material): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const current = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const slot = String(current?.userData?.slot ?? current?.userData?.gltfName ?? current?.name ?? '');
    if (mesh.userData.cardBack === true || mesh.name === 'card__back' || slot.startsWith('M_CardBack')) {
      mesh.userData.cardBack = true;
      mesh.material = material;
    }
  });
}

export function setScale(obj: Object3D, s: number): void {
  obj.scale.setScalar(s);
}

export function setRotation(obj: Object3D, x: number, y: number, z: number, order: 'XYZ' | 'YXZ' = 'XYZ'): void {
  obj.rotation.set(x, y, z, order);
}

/** `node.quaternion = base · spin` (spin about the node's local axis). */
export function setSpun(node: Object3D, base: Quaternion, spin: Quaternion): void {
  node.quaternion.copy(base).multiply(spin);
}

export interface CameraPose {
  shot: ShotSpec;
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  /** Idle drift offset and pointer parallax (smoothed, −1..1) already combined into dx/dy by the caller. */
  dx: number;
  dy: number;
  /** Dolly toward the target, 0..1 (1 = PUSH_DISTANCE of the way). */
  push?: number;
  width: number;
  height: number;
}

const look = new Vector3();
/** Fraction of the camera → target distance covered by a full push-in (style bible §1.6). */
export const PUSH_DISTANCE = 0.1;

/** Places the backdrop camera (translation + a little look rotation) and applies the shot framing. */
export function poseBackdropCamera(cam: PerspectiveCamera, pose: CameraPose): void {
  const { position, target, dx, dy } = pose;
  const k = Math.min(1, Math.max(0, pose.push ?? 0)) * PUSH_DISTANCE;
  cam.position.set(position[0] + (target[0] - position[0]) * k + dx, position[1] + (target[1] - position[1]) * k + dy, position[2] + (target[2] - position[2]) * k);
  look.set(target[0] + dx * 0.5, target[1] + dy * 0.5, target[2]);
  cam.lookAt(look);
  const aspect = pose.width / Math.max(1, pose.height);
  const framing = frameShot(pose.shot, aspect);
  cam.fov = framing.fov;
  cam.aspect = aspect;
  cam.updateProjectionMatrix();
  applyLensShift(cam, framing.shiftX, framing.shiftY);
}
