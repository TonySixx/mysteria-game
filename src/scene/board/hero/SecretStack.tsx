import { useFrame } from '@react-three/fiber';
import { memo, Suspense, useEffect, useMemo, useRef } from 'react';
import { CylinderGeometry, type Group, type Mesh } from 'three';
import type { SecretState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { registerAnchor, useAnchor } from '../../anchors/anchors';
import { GameText } from '../../text/GameText';
import { useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry } from '../shared/geometry';
import { useModel } from '../../assets/useModel';
import { pieceTilt } from '../../layout/boardLayout';
import { glowMaterial, sideColor } from '../shared/materials';
import { easeOutBack, spring, stepSpring } from '../shared/springs';
import { secretPosition } from './secretLayout';

/** Collider = the sigil disc in its tilted frame. */
const proxyGeometry = new CylinderGeometry(0.4, 0.4, 0.3, 12);
proxyGeometry.translate(0, 0.08, 0);

/**
 * Secrets as gilded violet sigils (`pieces.secret`) hovering beside their hero. Own secrets show
 * a "?" and are inspectable with their name (fix B8); the opponent's show the eye rune only.
 * New secrets pop in; triggered ones are removed by the snapshot (the reveal is a cue).
 */
export const SecretStack = memo(function SecretStack({ side, secrets, hoveredKey, colorBlind }: { side: Side; secrets: SecretState[]; hoveredKey: string | null; colorBlind: boolean }) {
  return (
    <>
      {secrets.map((secret, i) => (
        <Secret key={secret.instanceId ?? `${side}:${i}`} side={side} index={i} id={secret.instanceId} known={secret.card !== null} hovered={hoveredKey === `secret:${side}:${i}`} colorBlind={colorBlind} />
      ))}
    </>
  );
});

function Secret({ side, index, id, known, hovered, colorBlind }: { side: Side; index: number; id: string | null; known: boolean; hovered: boolean; colorBlind: boolean }) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`secret:${side}:${index}`);
  const proxyRef = useProxyRef(registry, { kind: 'secret', side, index });
  const group = useRef<Group>(null);
  const anim = useRef({ t: 0, lift: spring(0) });
  const hoveredRef = useRef(hovered);
  const seed = useMemo(() => index * 1.7 + (side === 'self' ? 0 : 0.6), [index, side]);
  // Stood up toward the camera with the tokens' tilt rule (pieces artist decision).
  const { angle: tilt, lift } = pieceTilt('token', side, useLayoutProfile());
  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);
  // Also addressable by instance id (review L3): an index shifts when an earlier secret leaves.
  useEffect(() => {
    const g = group.current;
    if (!id || !g) return;
    return registerAnchor(`secret:${id}`, g);
  }, [id]);

  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    const a = anim.current;
    const real = controller.clock.realDelta;
    a.t = Math.min(1, a.t + real * 2.4);
    const lift = stepSpring(a.lift, hoveredRef.current ? 0.18 : 0, 14, real);
    g.position.y = Math.sin(state.clock.elapsedTime * 1.6 + seed) * 0.05 + lift;
    g.scale.setScalar(Math.max(0.001, easeOutBack(a.t, 2.2)));
  });

  const [x, y, z] = secretPosition(side, index);
  return (
    <group position={[x, y, z]}>
      <mesh geometry={flatQuadGeometry(1.2)} material={glowMaterial(sideColor(side, colorBlind), 0.5)} position-y={-y + 0.02} renderOrder={22} />
      <group position-y={lift} rotation-x={tilt}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
      </group>
      <group ref={group}>
        <group ref={anchorRef} position-y={lift} rotation-x={tilt}>
          <Suspense fallback={null}>
            <SecretSigil side={side} known={known} />
          </Suspense>
        </group>
      </group>
    </group>
  );
}

function SecretSigil({ side, known }: { side: Side; known: boolean }) {
  const model = useModel('pieces.secret', { side });
  const eye = model.nodes.secret__eye as Mesh | undefined;
  useEffect(() => setVisible(eye, !known), [eye, known]);
  return (
    <>
      <primitive object={model.scene} />
      {known && (
        <GameText position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.3} color="#E9FFFB" outlineWidth="12%">
          ?
        </GameText>
      )}
    </>
  );
}

/** Own known secrets show "?" instead of the eye. */
function setVisible(node: Mesh | undefined, visible: boolean): void {
  if (node) node.visible = visible;
}
