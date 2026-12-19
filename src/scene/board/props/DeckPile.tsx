import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import { BoxGeometry, type Group, type Mesh } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { deckPosition } from '../../layout/boardLayout';
import { CARD, PROPS } from '../../layout/dimensions';
import { createToonMaterial } from '../../materials/toon';
import { GameText } from '../../text/GameText';
import { useBackMaterial } from '../card/cardBack';
import { useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry, gemGeometry } from '../shared/geometry';
import { gemMaterial, outlineMaterial, shadowMaterial } from '../shared/materials';
import { spring, stepSpring } from '../shared/springs';

const W = CARD.width * PROPS.deckScale;
const D = CARD.height * PROPS.deckScale;
const PER_CARD = 0.016;
const boxGeometry = new BoxGeometry(W, 1, D);
boxGeometry.translate(0, 0.5, 0);
/** Outline hull with averaged corner normals, so the inverted hull does not crack at the corners (review L4). */
const hullGeometry = (() => {
  const g = boxGeometry.clone();
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const merged = mergeVertices(g);
  merged.computeVertexNormals();
  return merged;
})();
/** Collider = the stack itself in its tilted frame (review H3), at the height of a full deck. */
const proxyGeometry = new BoxGeometry(W, 0.5, D);
proxyGeometry.translate(0, 0.25, 0);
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
  const profile = useLayoutProfile();
  const edge = useMemo(() => createToonMaterial({ color: '#E7D8B0', emissive: '#3B2A12', emissiveIntensity: 0.25 }), []);
  const stack = useRef<Mesh>(null);
  const hull = useRef<Mesh>(null);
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
    // Stack, outline and badge all follow the animated height (review L4).
    for (const m of [stack.current, hull.current]) {
      if (!m) continue;
      m.scale.y = Math.max(0.001, h);
      m.visible = countRef.current > 0 || h > 0.004;
    }
    if (top.current) top.current.position.y = h;
  });

  const [x, , z] = deckPosition(side, profile);
  // The count sits on the outer corner, away from the rows, so a slot-7 token never hides it (review H4).
  const outer = x >= 0 ? 1 : -1;
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(D * 1.25)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <group rotation-x={DECK_TILT}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
        <group ref={anchorRef}>
          <mesh ref={stack} geometry={boxGeometry} material={materials} />
          <mesh ref={hull} geometry={hullGeometry} material={outlineMaterial('gold', 0.02)} />
          <group ref={top}>
            <group position={[outer * W * 0.46, 0.01, D * 0.4]}>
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
