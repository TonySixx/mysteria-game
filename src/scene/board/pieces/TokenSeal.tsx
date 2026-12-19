import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import type { Group } from 'three';
import type { UnitState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useModel } from '../../assets/useModel';
import type { ArtMaterial } from '../../materials/artMaterial';
import { useCardArt } from '../../textures/useCardArt';
import { useBatched } from '../batch/useBatched';
import { StatGem, type StatTone } from '../shared/StatGem';
import { spring, stepSpring } from '../shared/springs';
import { artOf, useModelArt } from './modelArt';

/** Number size on the model's stat gems (girdle radius the text is sized from): fits the gem table (≈0.26 wide). */
export const GEM_TEXT_RADIUS = 0.15;

type Vec3 = [number, number, number];
const at = (o: { position: { x: number; y: number; z: number } } | undefined, fallback: Vec3): Vec3 => (o ? [o.position.x, o.position.y, o.position.z] : fallback);

export interface TokenSealProps {
  unit: UnitState;
  side: Side;
  /** Receives the seal's art material (flash / desaturate from the token's animation). */
  artRef: RefObject<ArtMaterial | null>;
  attackTone: StatTone;
  healthTone: StatTone;
}

/**
 * The unit seal model (`pieces.token.<rarity>`, WP-ASSET-PIECES, prepared by WP-RENDER's
 * `useModel`) with the unit's art, its attack/health numbers standing on the model's gem
 * anchors, and the taunt shield add-on under it. Lies flat in its own space; the token tilts
 * and moves it. Suspends while the GLB loads.
 */
export function TokenSeal({ unit, side, artRef, attackTone, healthTone }: TokenSealProps) {
  const rarity = unit.card.rarity ?? 'common';
  const model = useModel(`pieces.token.${rarity}`, { side, rarity, artShape: 'circle' });
  const texture = useCardArt(unit.card.image, 512);
  useModelArt(model, texture);
  useBatched(model.scene);
  useEffect(() => {
    artRef.current = artOf(model);
    return () => {
      artRef.current = null;
    };
  }, [model, artRef]);
  return (
    <>
      <primitive object={model.scene} />
      <StatGem kind="attack" value={unit.attack} tone={attackTone} radius={GEM_TEXT_RADIUS} gem={false} gemNode={model.nodes.token__gemAttack} position={at(model.anchors.attackGem, [-0.48, 0.28, 0.5])} />
      <StatGem kind="health" value={unit.health} tone={healthTone} radius={GEM_TEXT_RADIUS} gem={false} gemNode={model.nodes.token__gemHealth} position={at(model.anchors.healthGem, [0.48, 0.28, 0.5])} />
      <TauntShield on={unit.taunt} side={side} />
    </>
  );
}

/** `pieces.token.taunt`: the heavy shield frame under a Taunt unit; rises in, sinks away. */
function TauntShield({ on, side }: { on: boolean; side: Side }) {
  const model = useModel('pieces.token.taunt', { side });
  useBatched(model.scene);
  const group = useRef<Group>(null);
  const amount = useRef(spring(on ? 1 : 0));
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const a = stepSpring(amount.current, onRef.current ? 1 : 0, 11, Math.min(dt, 0.1));
    g.visible = a > 0.01;
    g.scale.set(0.85 + 0.15 * a, Math.max(0.001, a), 0.85 + 0.15 * a);
    g.position.y = (a - 1) * 0.12 - 0.004;
  });
  return (
    <group ref={group} visible={on}>
      <primitive object={model.scene} />
    </group>
  );
}
