import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Box3, CylinderGeometry, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry, type Group, type Material, type Mesh, type PerspectiveCamera } from 'three';
import { useMatch, useMatchState } from '../../../match/react/matchContext';
import { selectHasPlayableAction, selectInputLocked, selectIsMyTurn } from '../../../match/selectors';
import { useAnchor } from '../../anchors/anchors';
import { useModel } from '../../assets/useModel';
import { endTurnPosition } from '../../layout/boardLayout';
import { PROPS } from '../../layout/dimensions';
import { endTurnCrystalMaterial } from '../../materials';
import { GameText } from '../../text/GameText';
import { useBoardUiState, useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry } from '../shared/geometry';
import { isSmallScreen, minTextScale, pxPerWorldUnit } from '../shared/minText';
import { shadowMaterial } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { glowTexture } from '../shared/textures';
import { deskewMatrix } from './deskew';

/**
 * `pieces.endTurn` is a slab (pointy hexagon left/right, studs on the four tips, top ≈ 0.25) that
 * lies on the table like battlefield.png's: top face parallel to the stone, seen with the same
 * foreshortening as the table, its thickness showing along the near edge. Scaled so its
 * footprint is PROPS.endTurnWidth × endTurnDepth (≈ 1.2 token diameters wide, near the reference).
 */
const W = PROPS.endTurnWidth;
const D = PROPS.endTurnDepth;
/**
 * The slab is not turned (that tilts the label baseline) but de-skewed (`deskewMatrix`): seen
 * from the match camera the left and right studs stay on one horizontal line, the top and bottom
 * studs on one vertical line, like the reference's level plaque.
 */
const slabAt = new Vector3();
/** Height of the slab's collider (frame, crystal and studs). */
const SLAB_H = 0.34;
/** Collider = the slab itself, a hexagon on the table (review H3). */
const proxyGeometry = new CylinderGeometry(W / 2, W / 2, SLAB_H, 6, 1, false, Math.PI / 2);
proxyGeometry.scale(1, 1, D / (Math.sqrt(3) * (W / 2)));
proxyGeometry.translate(0, SLAB_H / 2, 0);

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
  const skew = useRef<Group>(null);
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
    const sk = skew.current;
    if (!b || !h || !sk) return;
    sk.parent?.getWorldPosition(slabAt);
    slabAt.y = 0.25;
    deskewMatrix(state.camera, slabAt, sk.matrix);
    sk.matrixWorldNeedsUpdate = true;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    const press = stepSpring(a.press, p.pressed && p.ready ? 1 : 0, 22, real);
    const hover = stepSpring(a.hover, p.hovered && p.ready ? 1 : 0, 16, real);
    // Pressed, the slab sinks into the stone a little; hovered, it swells slightly.
    b.position.set(0, -press * 0.06, 0);
    b.scale.set(1 + hover * 0.04 - press * 0.02, 1 - press * 0.15, 1 + hover * 0.04 - press * 0.02);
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
      <mesh geometry={flatQuadGeometry(W * 1.45)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      {/* the crystal's light pooling on the stone around the slab */}
      <mesh ref={halo} geometry={flatQuadGeometry(W * 2.3)} material={glow} position-y={0.02} renderOrder={22} />
      <group ref={skew} matrixAutoUpdate={false}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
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

/** Label: the `label` preset (white, thin dark-teal outline, 128 px glyphs) in battlefield.png's bold rounded sans, ~70 % of the crystal's width. */
const LABEL_WIDTH = 0.86;
const LABEL_EM = 0.7;
const LABEL_LINE = 0.92;
/**
 * The label lies on the crystal's face, just clear of its facets (face top ≈ 0.235), a little
 * toward the near edge: lying flat, the face's near half looks bigger on screen, so this centres
 * the two lines on it with equal margins.
 */
const LABEL_Y = 0.25;
const LABEL_Z = 0.09;
/**
 * Phones only: the flat label would fall under the 11 px rule (the table's foreshortening), so
 * the LABEL (not the slab) leans toward the camera this much there.
 */
const LABEL_PHONE_TILT = 0.55;
const labelAt = new Vector3();
const labelScale = new Vector3();
const labelUp = new Vector3();
const toCamera = new Vector3();
const labelQ = new Quaternion();

function EndTurnModel({ live, hovered, myTurn, over }: { live: boolean; hovered: boolean; myTurn: boolean; over: boolean }) {
  const model = useModel('pieces.endTurn');
  const crystal = model.nodes['end-turn__crystal'] as Mesh | undefined;
  const labelRef = useRef<Group>(null);
  // Shared per-state crystal materials (WP-RENDER): swapped, never mutated.
  useEffect(() => swapMaterial(crystal, endTurnCrystalMaterial(!live ? 'waiting' : hovered ? 'hover' : 'ready')), [crystal, live, hovered]);
  // The GLB (studs included) scaled to its table footprint, PROPS.endTurnWidth × endTurnDepth:
  // drawn deeper than built, so lying flat it reads on screen like the reference's plaque
  // (≈ 1.3 wide per high) instead of a thin sliver. Height follows the width.
  const fit = useMemo<[number, number, number]>(() => {
    const box = new Box3().setFromObject(model.gltf.scene);
    const sx = box.max.x > box.min.x ? W / (box.max.x - box.min.x) : 1;
    const sz = box.max.z > box.min.z ? D / (box.max.z - box.min.z) : sx;
    return [sx, sx, sz];
  }, [model]);
  const longest = myTurn ? 4 : 5;
  const fontSize = Math.min(0.31, LABEL_WIDTH / (longest * LABEL_EM));
  // Phone rule: the label's cap height on screen (foreshortening included) never drops under
  // 11 CSS px; on phones it leans toward the camera first (it may overhang the crystal).
  useFrame(({ camera, size }) => {
    const g = labelRef.current;
    if (!g || !g.parent) return;
    const tilt = isSmallScreen(size.width, size.height) ? LABEL_PHONE_TILT : 0;
    g.rotation.x = -Math.PI / 2 + tilt;
    g.position.y = LABEL_Y;
    g.scale.setScalar(1);
    g.updateWorldMatrix(true, false);
    g.getWorldPosition(labelAt);
    g.parent.getWorldScale(labelScale);
    labelUp.set(0, 1, 0).applyQuaternion(g.getWorldQuaternion(labelQ));
    const facing = Math.sqrt(Math.max(0.05, 1 - labelUp.dot(toCamera.copy(camera.position).sub(labelAt).normalize()) ** 2));
    const s = minTextScale(fontSize * labelScale.x * facing, pxPerWorldUnit(camera as PerspectiveCamera, size.height, labelAt));
    g.scale.setScalar(s);
    // A leaning label is raised so its lower line stays above the crystal's face.
    g.position.y = LABEL_Y + fontSize * LABEL_LINE * s * Math.sin(tilt);
  });
  return (
    <group scale={fit}>
      <primitive object={model.scene} />
      {!over && (
        <group ref={labelRef} position={[0, LABEL_Y, LABEL_Z]} rotation={[-Math.PI / 2, 0, 0]}>
          <GameText preset="label" font="body" fontSize={fontSize} lineHeight={LABEL_LINE} textAlign="center">
            {myTurn ? 'END\nTURN' : 'ENEMY\nTURN'}
          </GameText>
        </group>
      )}
    </group>
  );
}

function swapMaterial(mesh: Mesh | undefined, material: Material): void {
  if (mesh) mesh.material = material;
}
