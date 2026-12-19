import { useFrame } from '@react-three/fiber';
import { memo, Suspense, useEffect, useRef } from 'react';
import { BoxGeometry, type Group, type Material, type Mesh } from 'three';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { useModel } from '../../assets/useModel';
import { useCardBackMaterial } from '../../cardBacks/useCardBackMaterial';
import { deckPosition } from '../../layout/boardLayout';
import { PROPS } from '../../layout/dimensions';
import { useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry } from '../shared/geometry';
import { shadowMaterial } from '../shared/materials';
import { spring, stepSpring } from '../shared/springs';
import { StatGem } from '../shared/StatGem';

/** Footprint of `pieces.deck` (card laid portrait, gilded edges) and its full-stack height. */
const DECK_W = 1.36;
const DECK_D = 1.76;
const STACK_H = 0.29;
/** Cards at which the model's 12-slab stack is shown at full height. */
const FULL_DECK = 30;
/** A deck of one card still reads as a card, not a sheet of paper. */
const MIN_SCALE = 0.1;
/** Decks lean toward the camera a little, like the reference stacks… */
const DECK_TILT = 0.32;
/** …raised so the front edge stays on the table instead of sinking into it. */
const DECK_LIFT = Math.sin(DECK_TILT) * 0.95;
/** Collider = the stack itself in its tilted frame (review H3). */
const proxyGeometry = new BoxGeometry(DECK_W, STACK_H + 0.1, DECK_D);
proxyGeometry.translate(-0.08, (STACK_H + 0.1) / 2, 0.04);

const stackScale = (count: number) => (count <= 0 ? 0.001 : Math.max(MIN_SCALE, Math.min(1, count / FULL_DECK)));

/**
 * Deck pile beside the board (PARITY 71): `pieces.deck` with the owner's card back on the top
 * card; the stack's height follows the deck size and the count stands on the corner away
 * from the rows (review H4). Empty deck = the stack is gone, the count shows 0 (fatigue next).
 */
export const DeckPile = memo(function DeckPile({ side, count, cardBack }: { side: Side; count: number; cardBack: string | null | undefined }) {
  const registry = useProxies();
  const proxyRef = useProxyRef(registry, { kind: 'deck', side });
  const profile = useLayoutProfile();
  const [x, , z] = deckPosition(side, profile);
  // PROPS.deckScale: the piles are 0.8 of the model like battlefield.png (they flank End Turn closely).
  return (
    <group position={[x, 0, z]} scale={PROPS.deckScale}>
      <mesh geometry={flatQuadGeometry(DECK_D * 1.15)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <group position-y={DECK_LIFT} rotation-x={DECK_TILT}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
        <Suspense fallback={null}>
          <DeckModel side={side} count={count} cardBack={cardBack} outer={x >= 0 ? 1 : -1} />
        </Suspense>
      </group>
    </group>
  );
});

function DeckModel({ side, count, cardBack, outer }: { side: Side; count: number; cardBack: string | null | undefined; outer: 1 | -1 }) {
  const controller = useMatch();
  const model = useModel('pieces.deck', { side });
  const back = useCardBackMaterial(cardBack ?? null);
  const anchorRef = useAnchor(`prop:deck:${side}`);
  const stack = useRef<Group>(null);
  const badge = useRef<Group>(null);
  const height = useRef(spring(stackScale(count)));
  const countRef = useRef(count);
  useEffect(() => {
    countRef.current = count;
  }, [count]);

  // The owner's back on the top card (slot M_CardBack); the shared slot material is left alone.
  useEffect(() => assignMaterial(model.nodes.deck__back as Mesh | undefined, back), [model, back]);

  const countAt = model.anchors.count?.position;
  const cx = (countAt?.x ?? 0.6) * outer;
  const cy = countAt?.y ?? STACK_H;
  // The opponent's deck sits just above End Turn: its count goes on the far corner, clear of the crystal.
  const cz = (countAt?.z ?? 0.84) * (side === 'opponent' ? -1 : 1);

  useFrame(() => {
    // Stack and badge follow the animated height (review L4).
    const h = stepSpring(height.current, stackScale(countRef.current), 10, controller.clock.realDelta);
    if (stack.current) {
      stack.current.scale.y = h;
      stack.current.visible = h > 0.004;
    }
    if (badge.current) badge.current.position.y = Math.max(0.02, cy * h);
  });

  return (
    <group ref={anchorRef}>
      <group ref={stack}>
        <primitive object={model.scene} />
      </group>
      <group ref={badge} position={[cx, cy, cz]}>
        <StatGem kind={count > 0 ? 'mana' : 'manaDim'} value={count} radius={0.2} position={[0, 0.01, 0]} />
      </group>
    </group>
  );
}

function assignMaterial(mesh: Mesh | undefined, material: Material): void {
  if (mesh) mesh.material = material;
}
