import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import { Mesh, type BufferGeometry, type Group } from 'three';
import { useMatch } from '../../../match/react/matchContext';
import { useModel } from '../../assets/useModel';
import { useCardBackMaterial } from '../../cardBacks/useCardBackMaterial';
import { damp } from '../shared/springs';
import { HAND_DISTANCE, backPoses, type BackSpec, type CardPose } from './handFan';
import type { HandPoses } from './handPoses';
import type { HandFrame } from './HandCard';
import { CARD_MODEL_H } from './handModel';

export interface OpponentHandProps {
  count: number;
  cardBack: string;
  spec: BackSpec;
  frame: RefObject<HandFrame>;
  /** Last drawn pose of every back (the opponent's played card leaves from its back). */
  poses: HandPoses;
}

/**
 * The opponent's hand as the reference draws it: their card backs (their equipped design)
 * hanging from the top edge, only the lower part showing. Cards slide together as the count
 * changes; a new card drops in from above.
 */
export function OpponentHand({ count, cardBack, spec, frame, poses }: OpponentHandProps) {
  const model = useModel('pieces.card.hand.unit', { side: 'opponent' });
  const back = useCardBackMaterial(cardBack);
  const geometry = useMemo(() => (model.nodes.card__back instanceof Mesh ? (model.nodes.card__back.geometry as BufferGeometry) : null), [model]);
  if (!geometry) return null;
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Back key={i} index={i} count={count} spec={spec} frame={frame} geometry={geometry} material={back} poses={poses} />
      ))}
    </>
  );
}

function Back({ index, count, spec, frame, geometry, material, poses }: { index: number; count: number; spec: BackSpec; frame: RefObject<HandFrame>; geometry: BufferGeometry; material: Mesh['material']; poses: HandPoses }) {
  const controller = useMatch();
  const ref = useRef<Group>(null);
  const anim = useRef({ init: false, x: 0, y: 0, h: 0, roll: 0, aspect: 0, count: -1, spec: null as BackSpec | null, pose: null as CardPose | null });
  useFrame(() => {
    const g = ref.current;
    const f = frame.current;
    if (!g || !f) return;
    const a = anim.current;
    // The row is recomputed only when the aspect, the count or the spec changed.
    if (a.aspect !== f.aspect || a.count !== count || a.spec !== spec || !a.pose) {
      a.aspect = f.aspect;
      a.count = count;
      a.spec = spec;
      a.pose = backPoses(count, f.aspect, spec)[index] ?? null;
    }
    const pose = a.pose;
    if (!pose) return;
    const real = Math.min(controller.clock.realDelta, 0.1);
    if (!a.init) {
      a.init = true;
      Object.assign(a, {
        x: pose.x,
        y: pose.y + spec.cardH,
        h: pose.h,
        roll: pose.roll,
      });
    }
    a.x = damp(a.x, pose.x, 10, real);
    a.y = damp(a.y, pose.y, 10, real);
    a.h = damp(a.h, pose.h, 10, real);
    a.roll = damp(a.roll, pose.roll, 10, real);
    const depth = HAND_DISTANCE + 0.2 - pose.z;
    const vh = 2 * depth * f.tan;
    g.position.set(a.x * vh, a.y * vh, -depth);
    // Back toward the camera, upright.
    g.rotation.set(0, Math.PI, -a.roll);
    g.scale.setScalar((a.h * vh) / CARD_MODEL_H);
    poses.setBack(index, a.x, a.y, a.roll, a.h, pose.z);
  });
  return (
    <group ref={ref}>
      <mesh geometry={geometry} material={material} renderOrder={80} />
    </group>
  );
}
