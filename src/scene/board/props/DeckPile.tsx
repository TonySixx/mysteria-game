import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import { BoxGeometry, CylinderGeometry, type Group, type Mesh } from 'three';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { deckPosition } from '../../layout/boardLayout';
import { CARD } from '../../layout/dimensions';
import { createToonMaterial } from '../../materials/toon';
import { GameText } from '../../text/GameText';
import { useBackMaterial } from '../card/cardBack';
import { useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry, gemGeometry } from '../shared/geometry';
import { gemMaterial, outlineMaterial, shadowMaterial } from '../shared/materials';
import { spring, stepSpring } from '../shared/springs';

/** Deck piles are a little smaller than hand cards (reference proportions). */
export const DECK_SCALE = 0.78;
const W = CARD.width * DECK_SCALE;
const D = CARD.height * DECK_SCALE;
const PER_CARD = 0.016;
const boxGeometry = new BoxGeometry(W, 1, D);
boxGeometry.translate(0, 0.5, 0);
const proxyGeometry = new CylinderGeometry(W * 0.75, W * 0.75, 0.9, 8);
proxyGeometry.translate(0, 0.4, 0);
const badgeGeometry = gemGeometry(8, 0.24, 0.12, Math.PI / 8);
/** Decks lean toward the camera a little, like the reference stacks. */
const DECK_TILT = 0.32;

/**
 * Deck pile beside the board (PARITY 71): a stack whose height follows the deck size, the
 * owner's card back on top and a count badge. Empty deck = a faint outline (fatigue next).
 */
export const DeckPile = memo(function DeckPile({ side, count, cardBack }: { side: Side; count: number; cardBack: string }) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`prop:deck:${side}`);
  const proxyRef = useProxyRef(registry, { kind: 'deck', side });
  const back = useBackMaterial(cardBack);
  const edge = useMemo(() => createToonMaterial({ color: '#E7D8B0', emissive: '#3B2A12', emissiveIntensity: 0.25 }), []);
  const stack = useRef<Mesh>(null);
  const top = useRef<Group>(null);
  const height = useRef(spring(Math.max(1, count) * PER_CARD));
  const countRef = useRef(count);
  useEffect(() => {
    countRef.current = count;
  }, [count]);
  useEffect(() => () => edge.dispose(), [edge]);
  const materials = useMemo(() => [edge, edge, back, edge, edge, edge], [edge, back]);

  useFrame(() => {
    const h = stepSpring(height.current, Math.max(0.001, countRef.current * PER_CARD), 10, controller.clock.realDelta);
    if (stack.current) {
      stack.current.scale.y = Math.max(0.001, h);
      stack.current.visible = countRef.current > 0;
    }
    if (top.current) top.current.position.y = h;
  });

  const [x, , z] = deckPosition(side);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(D * 1.25)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
      <group rotation-x={DECK_TILT}>
        <group ref={anchorRef}>
          <mesh ref={stack} geometry={boxGeometry} material={materials} />
          <mesh geometry={boxGeometry} material={outlineMaterial('gold', 0.02)} scale-y={Math.max(0.001, count * PER_CARD)} visible={count > 0} />
          <group ref={top}>
            <group position={[0, 0.01, D * 0.42]}>
              <mesh geometry={badgeGeometry} material={gemMaterial(count > 0 ? 'mana' : 'manaDim')} />
              <GameText position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.26} color="#FFFFFF" outlineWidth="12%">
                {String(count)}
              </GameText>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
});
