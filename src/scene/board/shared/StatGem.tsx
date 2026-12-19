import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Mesh, Vector3, type Group, type Object3D } from 'three';
import { GameText } from '../../text/GameText';
import { gemGeometry } from './geometry';
import { gemMaterial, type GemKind } from './materials';
import { stepSpring, spring } from './springs';

export type StatTone = 'normal' | 'buffed' | 'damaged' | 'cheaper' | 'taxed';

const TONE_COLORS: Record<StatTone, string> = {
  normal: '#FFFFFF',
  buffed: '#7DFFA8',
  damaged: '#FF5A6B',
  cheaper: '#7DFFA8',
  taxed: '#FF5A6B',
};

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
}

/**
 * Faceted stat gem with its SDF number floating just above the table (style bible §1.2).
 * Changes of `value` pop the gem (overshoot) so buffs, damage and heals read at a glance.
 */
export function StatGem({ kind, value, tone = 'normal', radius, position = [0, 0, 0], facing = 'up', renderOrder, animate = true, gem = true, gemNode = null }: StatGemProps) {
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

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const s = stepSpring(pop.current, 1, 14, Math.min(dt, 0.1));
    g.scale.setScalar(s);
    if (gemNode) popAround(gemNode, s);
  });

  const rotation: [number, number, number] = facing === 'up' ? [0, 0, 0] : [Math.PI / 2, 0, 0];
  const digits = String(value).length;
  const fontSize = radius * (digits > 1 ? 1.32 : 1.5);
  return (
    <group position={position} rotation={rotation}>
      <group ref={group}>
        {gem && <mesh geometry={geometry} material={material} renderOrder={renderOrder} />}
        <GameText
          position={[0, gem ? height + 0.012 : 0.012, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          fontSize={fontSize}
          color={TONE_COLORS[tone]}
          outlineWidth="11%"
          renderOrder={renderOrder !== undefined ? renderOrder + 1 : undefined}
        >
          {String(value)}
        </GameText>
      </group>
    </group>
  );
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
