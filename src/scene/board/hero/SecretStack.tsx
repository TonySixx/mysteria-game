import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import { CircleGeometry, CylinderGeometry, MeshBasicMaterial, OctahedronGeometry, RingGeometry, type Group } from 'three';
import type { SecretState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { heroPosition } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';
import { GameText } from '../../text/GameText';
import { useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry } from '../shared/geometry';
import { crystalMaterial, glowMaterial, goldMaterial, outlineMaterial } from '../shared/materials';
import { easeOutBack, spring, stepSpring } from '../shared/springs';

const sigilGeometry = new OctahedronGeometry(0.3, 0);
sigilGeometry.scale(0.8, 1.15, 0.36);
const bezelGeometry = new OctahedronGeometry(0.34, 0);
bezelGeometry.scale(0.82, 1.18, 0.2);
const eyeGeometry = new RingGeometry(0.075, 0.1, 24);
eyeGeometry.scale(1.5, 0.85, 1);
const pupilGeometry = new CircleGeometry(0.045, 16);
const eyeMaterial = new MeshBasicMaterial({ color: '#FFE6FF', toneMapped: false });
const proxyGeometry = new CylinderGeometry(0.36, 0.36, 1.0, 8);
proxyGeometry.translate(0, 0.45, 0);

/** Where secret `i` of `side` floats: an arc beside the hero (reference: violet diamonds). */
export function secretPosition(side: Side, index: number): [number, number, number] {
  const [hx, , hz] = heroPosition(side);
  const r = HERO.diameter / 2 + 0.55;
  // Left of the hero, fanning upward: first one closest to the portrait.
  const angle = Math.PI * (0.92 + index * 0.17);
  return [hx + Math.cos(angle) * r * 1.05, 0.5, hz - Math.sin(angle) * r * 0.55 * (side === 'self' ? 1 : -1)];
}

/**
 * Secrets as small crystal diamonds hovering beside their hero. Own secrets carry a teal "?"
 * and are inspectable with their name (fix B8); the opponent's show an eye rune only.
 * New secrets pop in; triggered ones are removed by the snapshot (the reveal is a cue).
 */
export const SecretStack = memo(function SecretStack({ side, secrets, hoveredKey, colorBlind }: { side: Side; secrets: SecretState[]; hoveredKey: string | null; colorBlind: boolean }) {
  return (
    <>
      {secrets.map((secret, i) => (
        <Secret key={secret.instanceId ?? `${side}:${i}`} side={side} index={i} known={secret.card !== null} hovered={hoveredKey === `secret:${side}:${i}`} colorBlind={colorBlind} />
      ))}
    </>
  );
});

function Secret({ side, index, known, hovered }: { side: Side; index: number; known: boolean; hovered: boolean; colorBlind: boolean }) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`secret:${side}:${index}`);
  const proxyRef = useProxyRef(registry, { kind: 'secret', side, index });
  const group = useRef<Group>(null);
  const anim = useRef({ t: 0, lift: spring(0), pop: 0 });
  const hoveredRef = useRef(hovered);
  const seed = useMemo(() => index * 1.7 + (side === 'self' ? 0 : 0.6), [index, side]);
  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  useFrame((state) => {
    const g = group.current;
    if (!g) return;
    const a = anim.current;
    const real = controller.clock.realDelta;
    a.t = Math.min(1, a.t + real * 2.4);
    const lift = stepSpring(a.lift, hoveredRef.current ? 0.18 : 0, 14, real);
    g.position.y = Math.sin(state.clock.elapsedTime * 1.6 + seed) * 0.06 + lift;
    g.rotation.y = Math.sin(state.clock.elapsedTime * 0.9 + seed) * 0.35;
    g.scale.setScalar(Math.max(0.001, easeOutBack(a.t, 2.2)));
  });

  const [x, y, z] = secretPosition(side, index);
  const color = side === 'self' ? '#B47BFF' : '#C25BFF';
  return (
    <group position={[x, y, z]}>
      <mesh geometry={flatQuadGeometry(1.1)} material={glowMaterial('#A64DFF', 0.55)} position-y={-0.45} renderOrder={22} />
      <mesh ref={proxyRef} geometry={proxyGeometry} position-y={-0.5} visible={false} />
      <group ref={group}>
        <group ref={anchorRef} rotation-x={-0.5}>
          <mesh geometry={bezelGeometry} material={goldMaterial(side)} position-z={-0.03} />
          <mesh geometry={bezelGeometry} material={outlineMaterial('gold', 0.025)} position-z={-0.03} />
          <mesh geometry={sigilGeometry} material={crystalMaterial(color, 0.85)} />
          {known ? (
            <GameText position={[0, -0.01, 0.13]} fontSize={0.26} color="#E9FFFB" outlineWidth="12%">
              ?
            </GameText>
          ) : (
            <group position-z={0.115}>
              <mesh geometry={eyeGeometry} material={eyeMaterial} />
              <mesh geometry={pupilGeometry} material={eyeMaterial} position-z={0.005} />
            </group>
          )}
        </group>
      </group>
    </group>
  );
}
