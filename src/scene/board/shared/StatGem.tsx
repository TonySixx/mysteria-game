import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Euler, Mesh, Quaternion, Vector3, type Group, type Object3D, type PerspectiveCamera } from 'three';
import { GameText } from '../../text/GameText';
import { gemGeometry } from './geometry';
import { gemMaterial, type GemKind } from './materials';
import { isSmallScreen, minTextScale, pxPerWorldUnit } from './minText';
import { stepSpring, spring } from './springs';

export type StatTone = 'normal' | 'buffed' | 'damaged' | 'cheaper' | 'taxed';

const TONE_COLORS: Record<StatTone, string> = {
  normal: '#FFFFFF',
  buffed: '#7DFFA8',
  damaged: '#FF5A6B',
  cheaper: '#7DFFA8',
  taxed: '#FF5A6B',
};

function outlineProps(outline: { color: string; width: string } | null | undefined): { outlineWidth?: number | string; outlineColor?: string } {
  if (outline === null) return { outlineWidth: 0 };
  return outline ? { outlineWidth: outline.width, outlineColor: outline.color } : {};
}

const SHAPES: Record<GemKind, { sides: number; angle: number }> = {
  attack: { sides: 6, angle: Math.PI / 2 },
  health: { sides: 6, angle: 0 },
  mana: { sides: 8, angle: Math.PI / 8 },
  manaDim: { sides: 8, angle: Math.PI / 8 },
};

export interface StatGemProps {
  kind: GemKind;
  value: number;
  tone?: StatTone;
  /** Girdle radius in world units. */
  radius: number;
  position?: [number, number, number];
  /** Text faces +Y (board pieces) or +Z (cards). */
  facing?: 'up' | 'front';
  renderOrder?: number;
  /** Pop when the value changes (stats tick, damage). */
  animate?: boolean;
  /**
   * Draw the gem itself (procedural pieces). Off when the gem belongs to a model: then only the
   * number is drawn, standing on `position` (the model's gem anchor), and `gemNode` pops with it.
   */
  gem?: boolean;
  gemNode?: Object3D | null;
  /** Number outline (default: the `stat` text preset's); null = none (a dark gem gives the contrast, one draw less). */
  outline?: { color: string; width: string } | null;
}

/**
 * Faceted stat gem with its SDF number floating just above the table (style bible §1.2).
 * Changes of `value` pop the gem (overshoot) so buffs, damage and heals read at a glance.
 */
export function StatGem({ kind, value, tone = 'normal', radius, position = [0, 0, 0], facing = 'up', renderOrder, animate = true, gem = true, gemNode = null, outline }: StatGemProps) {
  const shape = SHAPES[kind];
  const height = radius * 0.55;
  const geometry = gemGeometry(shape.sides, radius, height, shape.angle);
  const material = gemMaterial(kind);
  const group = useRef<Group>(null);
  const pop = useRef(spring(1));
  const last = useRef(value);

  useEffect(() => {
    if (!animate || last.current === value) return;
    last.current = value;
    pop.current.x = 1.55;
    pop.current.v = 0;
  }, [value, animate]);

  const rotation: [number, number, number] = facing === 'up' ? [0, 0, 0] : [Math.PI / 2, 0, 0];
  const digits = String(value).length;
  const fontSize = radius * (digits > 1 ? 1.32 : 1.5);
  const textY = gem ? height + 0.012 : 0.012;
  const textRef = useRef<Group>(null);

  useFrame(({ camera, size }, dt) => {
    const g = group.current;
    if (!g) return;
    const s = stepSpring(pop.current, 1, 14, Math.min(dt, 0.1));
    g.scale.setScalar(s);
    if (gemNode) popAround(gemNode, s);
    const t = textRef.current;
    if (t) fitDigits(t, camera as PerspectiveCamera, size.width, size.height, fontSize, textY);
  });
  return (
    <group position={position} rotation={rotation}>
      <group ref={group}>
        {gem && <mesh geometry={geometry} material={material} renderOrder={renderOrder} />}
        <group ref={textRef} position={[0, textY, 0]} rotation={FLAT}>
          <GameText preset="stat" fontSize={fontSize} color={TONE_COLORS[tone]} {...outlineProps(outline)} renderOrder={renderOrder !== undefined ? renderOrder + 1 : undefined}>
            {String(value)}
          </GameText>
        </group>
      </group>
    </group>
  );
}

const FLAT: [number, number, number] = [-Math.PI / 2, 0, 0];
const flatQuat = new Quaternion().setFromEuler(new Euler(...FLAT));
const fit = { world: new Vector3(), scale: new Vector3(), parentQuat: new Quaternion(), toCamera: new Vector3() };

/**
 * Minimum on-screen size of stat digits (owner decision): the number is scaled up until its cap
 * height reaches MIN_DIGIT_PX at its depth, and on small screens it turns to face the camera
 * (lying flat it would be foreshortened), standing a little toward the camera so the seal it
 * overhangs does not clip it. The dark outline keeps it readable over the art.
 */
function fitDigits(t: Group, camera: PerspectiveCamera, width: number, height: number, fontSize: number, textY: number): void {
  const parent = t.parent;
  if (!parent || !camera.isPerspectiveCamera) return;
  t.position.set(0, textY, 0);
  t.quaternion.copy(flatQuat);
  t.scale.setScalar(1);
  t.updateMatrixWorld();
  t.getWorldPosition(fit.world);
  parent.getWorldScale(fit.scale);
  const k = minTextScale(fontSize * fit.scale.x, pxPerWorldUnit(camera, height, fit.world));
  t.scale.setScalar(k);
  if (!isSmallScreen(width, height)) return;
  // Face the camera: undo the parent's world rotation, then take the camera's.
  parent.getWorldQuaternion(fit.parentQuat);
  t.quaternion.copy(fit.parentQuat.invert()).multiply(camera.quaternion);
  // Stand half a digit toward the camera (local units of the parent).
  fit.toCamera.copy(camera.position).sub(fit.world).normalize().multiplyScalar((fontSize * k * 0.5) / Math.max(1e-3, fit.scale.x));
  fit.toCamera.applyQuaternion(fit.parentQuat);
  t.position.add(fit.toCamera);
}

/** Scales a model's gem node about the gem's centre (the node's origin is the model's). */
function popAround(node: Object3D, scale: number): void {
  let centre = node.userData.popCentre as Vector3 | undefined;
  if (!centre) {
    centre = new Vector3();
    if (node instanceof Mesh) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      node.geometry.boundingBox?.getCenter(centre);
    }
    node.userData.popCentre = centre;
  }
  node.scale.setScalar(scale);
  node.position.copy(centre).multiplyScalar(1 - scale);
}
