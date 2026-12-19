import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BoxGeometry, CylinderGeometry, MeshBasicMaterial, Vector3, type BufferGeometry, type Group, type Material, type Mesh, type PerspectiveCamera } from 'three';
import { useMatch, useMatchState } from '../../../match/react/matchContext';
import { selectHasPlayableAction, selectInputLocked, selectIsMyTurn } from '../../../match/selectors';
import { useAnchor } from '../../anchors/anchors';
import { useModel } from '../../assets/useModel';
import { endTurnPosition } from '../../layout/boardLayout';
import { endTurnCrystalMaterial } from '../../materials';
import { GameText } from '../../text/GameText';
import { useBoardUiState, useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry } from '../shared/geometry';
import { minTextScale, pxPerWorldUnit } from '../shared/minText';
import { goldMaterial, shadowMaterial } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { glowTexture } from '../shared/textures';

/** `pieces.endTurn` lies flat (pointy hexagon left/right, ≈1.7 × 1.45 with the studs). */
const HALF_W = 0.85;
const SQUASH = 0.85;
/** Stood up toward the camera, like the reference's leaning crystal. */
const FACE_TILT = 0.8;
/** Face centre above the footprint (PROPS.endTurnX/Z solved against the reference). */
const FACE_Y = 0.45;
const plinthGeometry = new BoxGeometry(1.2, 0.18, 0.5);
/** Collider = the hexagonal face itself (review H3). */
const proxyGeometry = new CylinderGeometry(HALF_W, HALF_W, 0.4, 6, 1, false, Math.PI / 2);
proxyGeometry.scale(1, 1, SQUASH);
proxyGeometry.translate(0, 0.12, 0);

const TEAL = '#2EE6D6';
const VIOLET = '#7B54D6';

/**
 * Faceted End Turn crystal in its gold frame on the right edge (`pieces.endTurn`). Teal when it
 * is my turn (pulsing brightly when nothing is left to do), violet "ENEMY TURN" otherwise; sinks
 * when pressed. Click/tap is handled by BoardInput through its proxy; Space/E also end the turn.
 */
export function EndTurnCrystal() {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor('prop:endTurn');
  const proxyRef = useProxyRef(registry, { kind: 'endTurn' });
  const myTurn = useMatchState(selectIsMyTurn);
  const locked = useMatchState(selectInputLocked);
  const pending = useMatchState((s) => s.interaction.mode === 'pending');
  // After the result the crystal is inert: no label, no glow (the game-over screen is up).
  const over = useMatchState((s) => s.presented.result !== null || s.authoritative.result !== null);
  const nothingLeft = useMatchState((s) => selectIsMyTurn(s) && !selectHasPlayableAction(s));
  const pressed = useBoardUiState((s) => s.endTurnPressed);
  const profile = useLayoutProfile();
  const hovered = useBoardUiState((s) => s.hoveredKey === 'endTurn');
  const glow = useMemo(() => new MeshBasicMaterial({ map: glowTexture(), color: TEAL, transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), []);
  const body = useRef<Group>(null);
  const halo = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
  const props = useRef({ ready: false, nothingLeft: false, pressed: false, hovered: false, over: false });
  const anim = useRef({ press: spring(0), hover: spring(0), mix: 0, sparkle: 0 });
  const ready = myTurn && !locked && !pending && !over;

  useEffect(() => {
    if (ready && !props.current.ready) anim.current.sparkle = 1;
    props.current = { ready, nothingLeft, pressed, hovered, over };
  }, [ready, nothingLeft, pressed, hovered, over]);
  useEffect(() => () => glow.dispose(), [glow]);

  useFrame((state) => {
    const b = body.current;
    const h = halo.current;
    if (!b || !h) return;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    const press = stepSpring(a.press, p.pressed && p.ready ? 1 : 0, 22, real);
    const hover = stepSpring(a.hover, p.hovered && p.ready ? 1 : 0, 16, real);
    b.position.set(0, -press * 0.05, 0);
    b.scale.setScalar(1 + hover * 0.04 - press * 0.03);
    a.mix = damp(a.mix, p.ready ? 1 : 0, 5, real);
    a.sparkle = Math.max(0, a.sparkle - real * 1.4);
    const pulse = p.nothingLeft && p.ready ? 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 4) : 0;
    h.material.color.set(p.ready ? TEAL : VIOLET);
    h.material.opacity = p.over ? 0 : 0.18 + a.mix * 0.35 + pulse * 0.45 + a.sparkle * 0.5;
    h.scale.setScalar(1 + pulse * 0.12 + a.sparkle * 0.25);
  });

  const [x, , z] = endTurnPosition(profile);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(2.6)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <mesh geometry={plinthGeometry} material={goldMaterial(null)} position={[0, 0.09, 0.1]} />
      <group position-y={FACE_Y} rotation-x={FACE_TILT}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
        <mesh ref={halo} geometry={flatQuadGeometry(4.2)} material={glow} position-y={-0.08} renderOrder={22} />
        <group ref={body}>
          <group ref={anchorRef}>
            <Suspense fallback={null}>
              <EndTurnModel live={ready} hovered={hovered} myTurn={myTurn} over={over} />
            </Suspense>
          </group>
        </group>
      </group>
    </group>
  );
}

/** Label: battlefield.png's bold rounded sans, white, thin dark-teal outline, ~70 % of the crystal's width. */
const LABEL_WIDTH = 0.86;
const LABEL_EM = 0.7;
const labelAt = new Vector3();
const labelScale = new Vector3();

function EndTurnModel({ live, hovered, myTurn, over }: { live: boolean; hovered: boolean; myTurn: boolean; over: boolean }) {
  const model = useModel('pieces.endTurn');
  const crystal = model.nodes['end-turn__crystal'] as Mesh | undefined;
  const labelRef = useRef<Group>(null);
  // Shared per-state crystal materials (WP-RENDER): swapped, never mutated.
  useEffect(() => swapMaterial(crystal, endTurnCrystalMaterial(!live ? 'waiting' : hovered ? 'hover' : 'ready')), [crystal, live, hovered]);
  const label = model.anchors.label?.position;
  const longest = myTurn ? 4 : 5;
  const fontSize = Math.min(0.31, LABEL_WIDTH / (longest * LABEL_EM));
  // Phone rule: the label's cap height never drops under 11 CSS px (it may overhang the crystal).
  useFrame(({ camera, size }) => {
    const g = labelRef.current;
    if (!g || !g.parent) return;
    g.scale.setScalar(1);
    g.getWorldPosition(labelAt);
    g.parent.getWorldScale(labelScale);
    g.scale.setScalar(minTextScale(fontSize * labelScale.x, pxPerWorldUnit(camera as PerspectiveCamera, size.height, labelAt)));
  });
  return (
    <>
      <primitive object={model.scene} />
      {!over && (
        <group ref={labelRef} position={[0, Math.max(label?.y ?? 0.18, 0.18) + 0.12, label?.z ?? 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <GameText font="body" fontSize={fontSize} lineHeight={0.92} textAlign="center" color="#FFFFFF" outlineWidth="5%" outlineColor="#0B3A46">
            {myTurn ? 'END\nTURN' : 'ENEMY\nTURN'}
          </GameText>
        </group>
      )}
    </>
  );
}

function swapMaterial(mesh: Mesh | undefined, material: Material): void {
  if (mesh) mesh.material = material;
}
