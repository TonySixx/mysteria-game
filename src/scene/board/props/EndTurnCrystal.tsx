import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BoxGeometry, Color, CylinderGeometry, MeshBasicMaterial, type BufferGeometry, type Group, type Mesh, type MeshToonMaterial } from 'three';
import { useMatch, useMatchState } from '../../../match/react/matchContext';
import { selectHasPlayableAction, selectInputLocked, selectIsMyTurn } from '../../../match/selectors';
import { useAnchor } from '../../anchors/anchors';
import { endTurnPosition } from '../../layout/boardLayout';
import { PROPS } from '../../layout/dimensions';
import { createToonMaterial } from '../../materials/toon';
import { GameText } from '../../text/GameText';
import { useBoardUiState, useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry, hexCrystalGeometry, hexFrameGeometry } from '../shared/geometry';
import { goldMaterial, outlineMaterial, shadowMaterial } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { glowTexture } from '../shared/textures';

/** Hexagon footprint from the layout contract (pointy left/right). */
const RADIUS = PROPS.endTurnWidth / 2;
const SQUASH = PROPS.endTurnDepth / PROPS.endTurnWidth;
const frameGeometry = hexFrameGeometry(RADIUS, 0.2, SQUASH, 0.16);
const crystalGeometry = hexCrystalGeometry(RADIUS - 0.17, SQUASH, 0.16);
const plinthGeometry = new BoxGeometry(1.2, 0.18, 0.5);
/** Collider = the hexagonal face itself (review H3), pointy left/right like the frame. */
const proxyGeometry = new CylinderGeometry(RADIUS, RADIUS, 0.4, 6, 1, false, Math.PI / 2);
proxyGeometry.rotateX(Math.PI / 2);
proxyGeometry.scale(1, SQUASH, 1);
/** Faces the camera (upright crystal leaning back with the view). */
const FACE_TILT = -0.78;
/** The standing crystal's face centre: over the footprint (PROPS.endTurnX/Z solved against the reference). */
const FACE_OFFSET: [number, number, number] = [0, RADIUS * SQUASH * 0.72, 0];

const TEAL = new Color('#2EE6D6');
const TEAL_CORE = new Color('#0E8C99');
const VIOLET = new Color('#7B54D6');
const VIOLET_CORE = new Color('#2B1A6A');

/**
 * Hexagonal End Turn crystal in a gold bezel on the right edge (reference). Teal when it is my
 * turn (pulsing brightly when nothing is left to do), violet "ENEMY TURN" otherwise; sinks when
 * pressed. Click/tap is handled by BoardInput through its proxy; Space/E also end the turn.
 */
export function EndTurnCrystal() {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor('prop:endTurn');
  const proxyRef = useProxyRef(registry, { kind: 'endTurn' });
  const myTurn = useMatchState(selectIsMyTurn);
  const locked = useMatchState(selectInputLocked);
  const pending = useMatchState((s) => s.interaction.mode === 'pending');
  const nothingLeft = useMatchState((s) => selectIsMyTurn(s) && !selectHasPlayableAction(s));
  const pressed = useBoardUiState((s) => s.endTurnPressed);
  const profile = useLayoutProfile();
  const hovered = useBoardUiState((s) => s.hoveredKey === 'endTurn');
  const crystal = useMemo(() => createToonMaterial({ color: '#2EE6D6', emissive: '#0E8C99', emissiveIntensity: 0.9, rim: '#E6FFFC', rimStrength: 0.9 }), []);
  const glow = useMemo(() => new MeshBasicMaterial({ map: glowTexture(), color: '#2EE6D6', transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  const body = useRef<Group>(null);
  const halo = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
  const core = useRef<Mesh<BufferGeometry, MeshToonMaterial>>(null);
  const props = useRef({ ready: false, nothingLeft: false, pressed: false, hovered: false });
  const anim = useRef({ press: spring(0), hover: spring(0), mix: 0, sparkle: 0 });
  const ready = myTurn && !locked && !pending;

  useEffect(() => {
    if (ready && !props.current.ready) anim.current.sparkle = 1;
    props.current = { ready, nothingLeft, pressed, hovered };
  }, [ready, nothingLeft, pressed, hovered]);
  useEffect(
    () => () => {
      crystal.dispose();
      glow.dispose();
    },
    [crystal, glow],
  );

  useFrame((state) => {
    const b = body.current;
    const h = halo.current;
    const c = core.current;
    if (!b || !h || !c) return;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    const press = stepSpring(a.press, p.pressed && p.ready ? 1 : 0, 22, real);
    const hover = stepSpring(a.hover, p.hovered && p.ready ? 1 : 0, 16, real);
    b.position.set(0, -press * 0.06, -press * 0.05);
    b.scale.setScalar(1 + hover * 0.04 - press * 0.03);
    a.mix = damp(a.mix, p.ready ? 1 : 0, 5, real);
    a.sparkle = Math.max(0, a.sparkle - real * 1.4);
    const m = c.material;
    m.color.copy(VIOLET).lerp(TEAL, a.mix);
    m.emissive.copy(VIOLET_CORE).lerp(TEAL_CORE, a.mix);
    const pulse = p.nothingLeft && p.ready ? 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 4) : 0;
    m.emissiveIntensity = 0.7 + a.mix * 0.5 + pulse * 0.9 + a.sparkle * 1.2;
    h.material.color.copy(VIOLET).lerp(TEAL, a.mix);
    h.material.opacity = 0.18 + a.mix * 0.35 + pulse * 0.45 + a.sparkle * 0.5;
    h.scale.setScalar(1 + pulse * 0.12 + a.sparkle * 0.25);
  });

  const [x, , z] = endTurnPosition(profile);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(2.6)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <mesh geometry={plinthGeometry} material={goldMaterial(null)} position={[FACE_OFFSET[0], 0.09, FACE_OFFSET[2] + 0.1]} />
      <group position={FACE_OFFSET} rotation-x={FACE_TILT}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
        <mesh ref={halo} geometry={flatQuadGeometry(4.2)} material={glow} rotation-x={Math.PI / 2} position-z={-0.12} renderOrder={22} />
        <group ref={body}>
          <group ref={anchorRef}>
            <mesh geometry={frameGeometry} material={goldMaterial(null)} />
            <mesh geometry={frameGeometry} material={outlineMaterial('gold', 0.03)} />
            <mesh ref={core} geometry={crystalGeometry} material={crystal} position-z={-0.02} />
            <GameText position={[0, 0.02, 0.24]} fontSize={0.36} lineHeight={0.95} textAlign="center" color="#FFFFFF" outlineWidth="9%" outlineColor="#0B3A46">
              {myTurn ? 'END\nTURN' : 'ENEMY\nTURN'}
            </GameText>
          </group>
        </group>
      </group>
    </group>
  );
}
