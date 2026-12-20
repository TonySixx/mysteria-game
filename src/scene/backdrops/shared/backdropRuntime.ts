/**
 * Per-frame mutations of backdrop three.js objects, kept out of the React components (three
 * objects are mutable by design; the React compiler lint forbids mutating hook values inline).
 */
import { LinearFilter, SRGBColorSpace, Vector3, type Color, type Material, type Mesh, type MeshBasicMaterial, type Object3D, type PerspectiveCamera, type Quaternion, type Texture } from 'three';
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

/** Full-frame painted plates and data maps: no mip chain (memory), linear minification. */
export function noMips(texture: Texture): Texture {
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

export function setMaterialMap(material: MeshBasicMaterial, map: Texture | null, fallback: Color | string): void {
  material.map = map;
  material.color.set(map ? '#ffffff' : fallback);
  material.needsUpdate = true;
}

export function writeRef(target: { current: number }, value: number): void {
  target.current = value;
}

export function writePair(target: { current: [number, number] }, x: number, y: number): void {
  target.current[0] = x;
  target.current[1] = y;
}

export function setPosition(obj: Object3D, x: number, y: number, z: number): void {
  obj.position.set(x, y, z);
}

/** Troika measures the unscaled line asynchronously. Leave room for the folds of
 * the gold ribbon and restore the original size when the next pack reuses this slot. */
export function fitRibbonName(text: Object3D & { textRenderInfo?: { blockBounds: ArrayLike<number> } | null }): void {
  const bounds = text.textRenderInfo?.blockBounds;
  if (!bounds) return;
  const width = bounds[2] - bounds[0];
  const available = 1.1;
  const scale = width > available ? available / width : 1;
  text.scale.set(scale, scale, 1);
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

export function setScale3(obj: Object3D, x: number, y: number, z: number): void {
  obj.scale.set(x, y, z);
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
  /** Re-aim at `focusPoint` and dolly toward it, 0..1 (1 = FOCUS_DOLLY of the way; e.g. the sealed tome on phones). */
  focus?: number;
  focusPoint?: readonly [number, number, number];
  width: number;
  height: number;
}

const look = new Vector3();
/** Fraction of the camera → target distance covered by a full push-in (style bible §1.6). */
export const PUSH_DISTANCE = 0.1;

/** Fraction of the camera → focus point distance covered at full `focus`. */
export const FOCUS_DOLLY = 0.5;
const eye = new Vector3();
const aim = new Vector3();

/** Places the backdrop camera (translation + a little look rotation) and applies the shot framing. */
export function poseBackdropCamera(cam: PerspectiveCamera, pose: CameraPose): void {
  const { dx, dy } = pose;
  eye.set(pose.position[0], pose.position[1], pose.position[2]);
  aim.set(pose.target[0], pose.target[1], pose.target[2]);
  const f = Math.min(1, Math.max(0, pose.focus ?? 0));
  if (f > 0 && pose.focusPoint) {
    // move with the re-aimed target, then dolly toward it
    look.set(pose.focusPoint[0], pose.focusPoint[1], pose.focusPoint[2]).sub(aim).multiplyScalar(f);
    aim.add(look);
    eye.add(look);
    eye.lerp(aim, f * FOCUS_DOLLY);
  }
  const k = Math.min(1, Math.max(0, pose.push ?? 0)) * PUSH_DISTANCE;
  cam.position.set(eye.x + (aim.x - eye.x) * k + dx, eye.y + (aim.y - eye.y) * k + dy, eye.z + (aim.z - eye.z) * k);
  look.set(aim.x + dx * 0.5, aim.y + dy * 0.5, aim.z);
  cam.lookAt(look);
  const aspect = pose.width / Math.max(1, pose.height);
  const framing = frameShot(pose.shot, aspect);
  cam.fov = framing.fov;
  cam.aspect = aspect;
  cam.updateProjectionMatrix();
  applyLensShift(cam, framing.shiftX, framing.shiftY);
}
