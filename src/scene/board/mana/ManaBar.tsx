import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type ColorRepresentation,
  type Group,
  type Material,
  type PerspectiveCamera,
} from 'three';
import type { Side } from '../../../domain/types';
import { useQuality } from '../../../quality/qualityStore';
import { useModel, useModelGltf } from '../../assets/useModel';
import { attachOutline } from '../../materials/outline';
import { createArcaneMaterial } from '../../materials/arcaneMaterial';
import { manaCrystalMaterial, materialForSlot } from '../../materials/slotMaterials';
import { GameText } from '../../text/GameText';
import { glowMaterial } from '../shared/materials';
import { ManaAnimator } from './manaAnimator';
import { cameraSpacePose, COMPACT, CRYSTAL, LABEL_BOX, LABEL_OUTLINE, labelFont, TRAY, type CameraSpacePose, type ManaBarPlacement } from './manaLayout';
import { compactPlateGeometry, lockTexture, mergeByMaterial, unitQuad } from './manaPieces';
import { compactValues, counterText, MANA_SLOTS, type ManaValues } from './manaState';

/** Distance of the bars in front of the camera (the hand plane is at 3.5: lifted cards cover them). */
export const BAR_DISTANCE = 4;
/** Render order band of camera-space HUD pieces (ARCHITECTURE section 6.5: 80 = hand). */
const ORDER = { plate: 80, crystals: 81, glow: 82, lock: 83, label: 84 } as const;
/** Lit crystal tint over `manaCrystalMaterial('lit')` (already the reference's cyan): neutral. */
const LIT_TINT = [1, 1, 1] as const;
/** An empty socket sits inside its bezel with a dark rim around it (battlefield.png). */
const CRYSTAL_SCALE = 0.86;
/** A lit crystal is larger than its bezel and leans right ~20° (battlefield.png: the lit gems cover the rings). */
const LIT_SCALE = 1.1;
const LIT_TILT = (-20 * Math.PI) / 180;
/** Glow halo and lock rune sizes (plate units). */
const GLOW_SIZE = 0.42;
/** The glow lies over the crystals (they light up from within) and spills onto the plate. */
const GLOW_Z = 0.13;
const LOCK_SIZE = 0.2;
/** Counter colours: rest, temporary mana above the owned crystals, refusal blink. */
const LABEL_REST = new Color('#FFF6E0');
const LABEL_BONUS = new Color('#FFE08A');
const LABEL_REFUSED = new Color('#FF4A4A');
/** Temporary (bonus) crystals: their own gold-amber crystal body (a tint cannot turn the cyan gem gold). */
const BONUS_GOLD = '#F2B12E';
const bonusMaterial = (() => {
  let m: Material | null = null;
  return () =>
    (m ??= createArcaneMaterial({
      name: 'mana-crystal:bonus',
      family: 'crystal',
      manaCut: true,
      vertexColors: true,
      ramp: { shadow: BONUS_GOLD, mid: BONUS_GOLD, lit: BONUS_GOLD },
      albedo: BONUS_GOLD,
      core: BONUS_GOLD,
      edge: '#FFF1C2',
      glow: 2.4,
      stageRim: 0.15,
    }));
})();

const noRaycast = () => undefined;
const lockMaterial = (() => {
  let m: MeshBasicMaterial | null = null;
  return () => (m ??= new MeshBasicMaterial({ map: lockTexture(), transparent: true, depthWrite: false, toneMapped: false }));
})();

// Per-frame scratch (no allocation in the frame loop).
const matrix = new Matrix4();
const position = new Vector3();
const scale = new Vector3();
const identity = new Quaternion();
const tilt = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), LIT_TILT);
const offset = new Vector3();
const color = new Color();

export interface ManaRefusalSignal {
  /** What the refused play cost (null = unknown). */
  cost: number | null;
  /** Changes for every refusal (re-triggers the same cost). */
  at: number;
}

export interface ManaBarProps {
  side: Side;
  values: ManaValues;
  /** Where and how big (manaLayout `computeManaLayout`). */
  placement: ManaBarPlacement;
  /** A pending payment: the crystals it would spend pulse; what it cannot pay glows red. */
  previewCost?: number;
  /** A play refused for lack of mana: the bar shakes, the missing sockets flash red. */
  refusal?: ManaRefusalSignal | null;
  /** Changes to snap to the state without animating (board resync). */
  resyncAt?: number;
  reducedMotion?: boolean;
  /** Real-time clock of the match (`controller.clock`); the frame delta when absent. */
  clock?: { readonly realDelta: number };
}

/**
 * One player's mana bar, drawn in camera space (mount it inside `createPortal(children, camera)`, see
 * `ManaBars`): the gold tray of `pieces.mana.tray` with ten instanced crystals and the
 * "current/max" counter, or the compact plate (one crystal and the counter) where the full tray
 * does not fit. Suspends while the models load.
 */
export function ManaBar({ side, values, placement, previewCost, refusal, resyncAt, reducedMotion = false, clock }: ManaBarProps) {
  const compact = placement.variant === 'compact';
  const size = useThree((s) => s.size);
  const decorative = useQuality((s) => s.tier !== 'low');
  const crystalGeometry = useCrystalGeometry();
  const [animator] = useState(() => new ManaAnimator(reducedMotion, decorative));
  const root = useRef<Group>(null);
  const label = useRef<Group>(null);
  const text = useRef<Mesh & { color: ColorRepresentation }>(null);
  const pose = useRef<CameraSpacePose>({ x: 0, y: 0, z: -BAR_DISTANCE, scale: 1 });
  const shown = useMemo(() => (compact ? compactValues(values) : values), [compact, values]);
  const shownRef = useRef(shown);
  const counter = counterText(values);
  const bonus = values.mana > values.maxMana;
  const last = useRef<{ values: ManaValues | null; compact: boolean }>({ values: null, compact });

  const meshes = useMemo(() => createCrystalMeshes(crystalGeometry, compact ? 1 : MANA_SLOTS), [crystalGeometry, compact]);
  useLayoutEffect(() => {
    animator.invalidate();
    return () => meshes.all.forEach((m) => m.dispose());
  }, [animator, meshes]);

  useEffect(() => animator.setReducedMotion(reducedMotion), [animator, reducedMotion]);
  useEffect(() => animator.setDecorative(decorative), [animator, decorative]);
  useLayoutEffect(() => {
    const prev = last.current;
    shownRef.current = shown;
    // A variant switch (resize) snaps; otherwise the change animates.
    animator.setState(shown, prev.compact === compact);
    if (compact && prev.values && prev.compact && prev.values.mana !== values.mana) animator.ping(0, values.mana > prev.values.mana);
    last.current = { values, compact };
  }, [animator, shown, values, compact]);
  useEffect(() => animator.setPreview(compact ? null : (previewCost ?? null)), [animator, previewCost, compact]);
  useEffect(() => {
    if (refusal && !compact) animator.refuse(refusal.cost);
  }, [animator, refusal, compact]);
  // Only a new resync snaps (state changes animate through the effect above).
  useEffect(() => {
    if (resyncAt) animator.setState(shownRef.current, false);
  }, [animator, resyncAt]);

  useFrame((state, delta) => {
    const g = root.current;
    if (!g) return;
    const camera = state.camera as PerspectiveCamera;
    const p = cameraSpacePose(placement.rect, placement.variant, size, camera.fov, BAR_DISTANCE, pose.current);
    g.position.set(p.x + animator.shakeX * p.scale, p.y, p.z);
    g.scale.setScalar(p.scale);
    if (!animator.step(clock ? clock.realDelta : delta)) return;
    writeInstances(animator, meshes, compact);
    if (label.current) label.current.scale.setScalar(animator.labelPop);
    if (text.current) {
      color.copy(bonus ? LABEL_BONUS : LABEL_REST).lerp(LABEL_REFUSED, animator.labelFlash);
      const hex = color.getHex();
      if (text.current.color !== hex) text.current.color = hex;
    }
  });

  return (
    <group ref={root} name={`mana-bar:${side}`}>
      {compact ? <CompactPlate /> : <TrayPlate />}
      <primitive object={meshes.spent} />
      <primitive object={meshes.lit} />
      <primitive object={meshes.bonus} />
      <primitive object={meshes.glow} />
      <primitive object={meshes.lock} />
      <group ref={label} position={[LABEL_BOX[placement.variant].x, TRAY.labelY, TRAY.labelZ + 0.02]}>
        <GameText
          ref={text}
          fontSize={labelFont(counter, placement.variant)}
          color={bonus ? '#FFE08A' : '#FFF6E0'}
          outlineWidth={`${LABEL_OUTLINE * 100}%`}
          renderOrder={ORDER.label}
          raycast={noRaycast}
        >
          {counter}
        </GameText>
      </group>
    </group>
  );
}

function useCrystalGeometry(): BufferGeometry {
  const gltf = useModelGltf('pieces.mana.crystal');
  return useMemo(() => {
    let found: BufferGeometry | null = null;
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!found && mesh.isMesh) found = mesh.geometry;
    });
    if (!found) throw new Error('pieces.mana.crystal has no mesh');
    return found;
  }, [gltf]);
}

interface CrystalMeshes {
  lit: InstancedMesh;
  bonus: InstancedMesh;
  spent: InstancedMesh;
  glow: InstancedMesh;
  lock: InstancedMesh;
  all: InstancedMesh[];
  slots: number;
}

function instanced(geometry: BufferGeometry, material: Material, count: number, order: number, name: string): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  for (let i = 0; i < count; i += 1) {
    mesh.setMatrixAt(i, matrix.makeScale(0, 0, 0));
    mesh.setColorAt(i, color.setRGB(1, 1, 1));
  }
  mesh.instanceColor?.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.raycast = noRaycast;
  mesh.visible = false;
  return mesh;
}

/**
 * The instanced parts: lit crystals (render team's mana gem slot), spent crystals (enamel, as
 * `pieces.mana.crystalSpent`), the glow halos (additive, one draw while anything glows) and the
 * overload lock runes. A part with nothing to show is hidden (no draw call).
 */
function createCrystalMeshes(geometry: BufferGeometry, slots: number): CrystalMeshes {
  // Lit: faceted blooming cyan; spent: an empty dark socket (render team, battlefield.png).
  const lit = instanced(geometry, manaCrystalMaterial('lit'), slots, ORDER.crystals, 'mana:lit');
  const spent = instanced(geometry, manaCrystalMaterial('spent'), slots, ORDER.crystals, 'mana:spent');
  const bonus = instanced(geometry, bonusMaterial(), slots, ORDER.crystals, 'mana:bonus');
  const glow = instanced(unitQuad(), glowMaterial('#FFFFFF', 1), slots, ORDER.glow, 'mana:glow');
  const lock = instanced(unitQuad(), lockMaterial(), slots, ORDER.lock, 'mana:lock');
  return { lit, bonus, spent, glow, lock, all: [lit, bonus, spent, glow, lock], slots };
}

/** Socket centre x of slot `i` (plate units). */
function socketX(i: number, compact: boolean): number {
  return compact ? COMPACT.crystalX : TRAY.socket0X + i * TRAY.socketPitch;
}

function setCrystal(mesh: InstancedMesh, i: number, x: number, k: number, lit = false): void {
  // Scales (and a lit one tilts) about the crystal's centre (its pivot is the bottom tip).
  const s = Math.max(0, k) * (lit ? LIT_SCALE : CRYSTAL_SCALE);
  const turn = lit ? tilt : identity;
  offset.set(0, (CRYSTAL.height / 2) * s, 0).applyQuaternion(turn);
  position.set(x - offset.x, TRAY.socketY + CRYSTAL.height / 2 - offset.y, TRAY.socketZ);
  scale.setScalar(s);
  mesh.setMatrixAt(i, matrix.compose(position, turn, scale));
}

function setQuad(mesh: InstancedMesh, i: number, x: number, y: number, z: number, s: number): void {
  position.set(x, y, z);
  scale.setScalar(Math.max(0, s));
  mesh.setMatrixAt(i, matrix.compose(position, identity, scale));
}

function writeInstances(a: ManaAnimator, m: CrystalMeshes, compact: boolean): void {
  let lit = false;
  let gold = false;
  let spent = false;
  let glow = false;
  let lock = false;
  for (let i = 0; i < m.slots; i += 1) {
    const x = socketX(i, compact);
    const isBonus = a.bonus[i] > 0;
    setCrystal(m.lit, i, x, isBonus ? 0 : a.lit[i], true);
    setCrystal(m.bonus, i, x, isBonus ? a.lit[i] : 0, true);
    const b = a.bright[i];
    m.lit.setColorAt(i, color.setRGB(b * LIT_TINT[0], b * LIT_TINT[1], b * LIT_TINT[2]));
    m.bonus.setColorAt(i, color.setRGB(b, b, b));
    setCrystal(m.spent, i, x, a.spent[i]);
    const r = a.glow[i * 3];
    const g = a.glow[i * 3 + 1];
    const bl = a.glow[i * 3 + 2];
    const on = r + g + bl > 0.01;
    setQuad(m.glow, i, x, TRAY.socketY + CRYSTAL.height / 2, GLOW_Z, on ? GLOW_SIZE : 0);
    m.glow.setColorAt(i, color.setRGB(r, g, bl));
    setQuad(m.lock, i, x, TRAY.socketY + CRYSTAL.height * 0.32, TRAY.socketZ + 0.11, LOCK_SIZE * a.lock[i]);
    lit ||= !isBonus && a.lit[i] > 0.001;
    gold ||= isBonus && a.lit[i] > 0.001;
    spent ||= a.spent[i] > 0.001;
    glow ||= on;
    lock ||= a.lock[i] > 0.001;
  }
  for (const mesh of m.all) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  m.lit.visible = lit;
  m.bonus.visible = gold;
  m.spent.visible = spent;
  m.glow.visible = glow;
  m.lock.visible = lock;
}

/** `pieces.mana.tray` merged per material (gold, enamel) plus its outline hull. */
function TrayPlate() {
  const model = useModel('pieces.mana.tray');
  const group = useRef<Group>(null);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    model.scene.traverse((o) => {
      o.renderOrder = ORDER.plate;
      o.raycast = noRaycast;
    });
    const merged = mergeByMaterial(model.scene);
    const meshes = (merged?.parts ?? []).map((p) => {
      const mesh = new Mesh(p.geometry, p.material);
      mesh.name = `mana-tray:${p.material.name || p.material.type}`;
      mesh.renderOrder = ORDER.plate;
      mesh.raycast = noRaycast;
      g.add(mesh);
      return mesh;
    });
    return () => {
      for (const mesh of meshes) g.remove(mesh);
      merged?.undo();
    };
  }, [model]);
  return (
    <group ref={group}>
      <primitive object={model.scene} />
    </group>
  );
}

/** Short gold pill with one socket (the opponent's bar on phones). */
function CompactPlate() {
  const { frame, panel } = compactPlateGeometry();
  const tierOutlines = useQuality((s) => s.settings.outlines);
  const frameMesh = useRef<Mesh>(null);
  const hull = useRef<Mesh | null>(null);
  useLayoutEffect(() => {
    const mesh = frameMesh.current;
    if (!mesh) return;
    hull.current = attachOutline(mesh);
    if (hull.current) {
      hull.current.renderOrder = ORDER.plate;
    }
    return () => {
      if (hull.current) {
        mesh.remove(hull.current);
        (hull.current.material as Material).dispose();
        hull.current = null;
      }
    };
  }, []);
  useEffect(() => {
    if (hull.current) hull.current.visible = tierOutlines;
  }, [tierOutlines]);
  return (
    <>
      <mesh ref={frameMesh} geometry={frame} material={materialForSlot('M_Gold')} renderOrder={ORDER.plate} raycast={noRaycast} />
      <mesh geometry={panel} material={materialForSlot('M_Enamel')} renderOrder={ORDER.plate} raycast={noRaycast} />
    </>
  );
}
