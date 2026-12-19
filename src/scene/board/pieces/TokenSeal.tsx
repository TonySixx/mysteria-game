import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { Group, Material } from 'three';
import type { UnitState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { StatGem, type StatTone } from '../shared/StatGem';
import { spring, stepSpring } from '../shared/springs';
import { usePiece } from './usePiece';

/** Number size on the model's stat gems (girdle radius the text is sized from). */
const GEM_TEXT_RADIUS = 0.185;

export interface TokenSealProps {
  unit: UnitState;
  side: Side;
  colorBlind: boolean;
  art: Material;
  attackTone: StatTone;
  healthTone: StatTone;
}

/**
 * The unit seal model (`pieces.token.<rarity>`, WP-ASSET-PIECES) with the unit's art, its
 * attack/health numbers standing on the model's gem anchors, and the taunt shield add-on under
 * it. Lies flat in its own space; the token tilts and moves it. Suspends while the GLB loads.
 */
export function TokenSeal({ unit, side, colorBlind, art, attackTone, healthTone }: TokenSealProps) {
  const rarity = unit.card.rarity ?? 'common';
  const piece = usePiece(`pieces.token.${rarity}`, { side, colorBlind, rarity, art });
  const { attackGem, healthGem } = piece.anchors;
  return (
    <>
      <primitive object={piece.root} />
      <StatGem
        kind="attack"
        value={unit.attack}
        tone={attackTone}
        radius={GEM_TEXT_RADIUS}
        gem={false}
        gemNode={piece.nodes.token__gemAttack}
        position={attackGem ? [attackGem.position.x, attackGem.position.y, attackGem.position.z] : [-0.47, 0.29, 0.52]}
      />
      <StatGem
        kind="health"
        value={unit.health}
        tone={healthTone}
        radius={GEM_TEXT_RADIUS}
        gem={false}
        gemNode={piece.nodes.token__gemHealth}
        position={healthGem ? [healthGem.position.x, healthGem.position.y, healthGem.position.z] : [0.47, 0.29, 0.52]}
      />
      <TauntShield on={unit.taunt} side={side} colorBlind={colorBlind} />
    </>
  );
}

/** `pieces.token.taunt`: the heavy shield frame under a Taunt unit; rises in, sinks away. */
function TauntShield({ on, side, colorBlind }: { on: boolean; side: Side; colorBlind: boolean }) {
  const piece = usePiece('pieces.token.taunt', { side, colorBlind });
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
      <primitive object={piece.root} />
    </group>
  );
}
