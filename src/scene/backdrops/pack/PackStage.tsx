import { useEffect, useMemo, type ReactNode } from 'react';
import { Suspense } from 'react';
import { useFrame } from '@react-three/fiber';
import { Quaternion, Vector3, type Material, type Object3D } from 'three';
import { useQuality } from '../../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../../settings/settingsStore';
import { useModelGltf } from '../../assets/useModel';
import skyPackUrl from '../../../assets/models/pack/sky-pack.webp';
import skyPackLowUrl from '../../../assets/models/pack/sky-pack-low.webp';
import { BackdropCamera } from '../shared/BackdropCamera';
import { tickUniforms } from '../shared/backdropRuntime';
import {
  applyBackdropMaterials,
  bakedMaterial,
  bakedMetalMaterial,
  createBackdropUniforms,
  emissiveMaterial,
  type BackdropGrade,
  type BackdropUniforms,
} from '../shared/backdropMaterials';
import { Motes } from '../shared/Motes';
import { SkyPlate } from '../shared/SkyPlate';
import { Vignette } from '../shared/Vignette';
import { crystalMaterial } from '../menu/crystalMaterial';
import { PaintedStage } from './PaintedStage';
import { anchorNode, PACK_CAMERA, PACK_COLORS, PACK_FOCUS, PACK_GRADE, PACK_SHOT, STAGE_ANCHORS } from './packSpec';

/** Plate UV kept fixed when cover-fitting the sky: centre of the platform in pack-opening.png. */
const SKY_ANCHOR = [0.5, 1 - 0.8] as const;

export interface StageAnchors {
  pack: { position: Vector3; quaternion: Quaternion } | null;
  cardEmit: Vector3 | null;
  /** Front-centre presentation point of a dropped card back (`BACK_DROP` in packSpec). */
  backDrop: Vector3 | null;
  slots: { position: Vector3; quaternion: Quaternion }[];
}

/** Anchors of the painted stage (fresh objects; the receiver may keep them). */
function paintedStageAnchors(): StageAnchors {
  const pose = (p: { position: readonly [number, number, number]; quaternion: readonly [number, number, number, number] }) => ({
    position: new Vector3(...p.position),
    quaternion: new Quaternion(...p.quaternion),
  });
  return {
    pack: pose(STAGE_ANCHORS.pack),
    cardEmit: new Vector3(...STAGE_ANCHORS.cardEmit),
    backDrop: new Vector3(...STAGE_ANCHORS.backDrop),
    slots: STAGE_ANCHORS.slots.map(pose),
  };
}

function readAnchors(root: Object3D): StageAnchors {
  const pose = (name: string) => {
    const a = root.getObjectByName(anchorNode(name));
    return a ? { position: a.position.clone(), quaternion: a.quaternion.clone() } : null;
  };
  const slots: StageAnchors['slots'] = [];
  for (let i = 0; i < 5; i++) {
    const s = pose(`slot${i}`);
    if (s) slots.push(s);
  }
  return { pack: pose('pack'), cardEmit: pose('cardEmit')?.position ?? null, backDrop: pose('backDrop')?.position ?? null, slots };
}

function StageModel({ uniforms, onAnchors, onReady }: { uniforms: BackdropUniforms; onAnchors?: (a: StageAnchors) => void; onReady?: () => void }) {
  const gltf = useModelGltf('pack.stage');
  const { scene, materials, anchors } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const made = applyBackdropMaterials(root, (slot, original) => {
      switch (slot) {
        case 'M_Unlit':
          return bakedMaterial(uniforms, original.map ?? null);
        case 'M_Gold':
          return bakedMetalMaterial(uniforms, {
            color: PACK_COLORS.gold,
            shine: 0.7,
          });
        case 'M_Emissive_Gold':
          return emissiveMaterial(uniforms, original.map ?? null, {
            color: PACK_COLORS.rune,
            intensity: 3.4,
            additive: true,
            pulse: 0.25,
            speed: 0.15,
          });
        case 'M_Emissive_Amber':
          return emissiveMaterial(uniforms, null, {
            color: PACK_COLORS.inlay,
            intensity: 2.6,
            pulse: 0.2,
            speed: 0.1,
          });
        case 'M_Crystal_Teal':
          return crystalMaterial(uniforms, {
            deep: PACK_COLORS.crystalDeep,
            mid: PACK_COLORS.crystalMid,
            bright: PACK_COLORS.crystalBright,
            halfHeight: 1.2,
            intensity: 1.5,
          });
        case 'M_Crystal_Violet':
          return emissiveMaterial(uniforms, null, {
            color: PACK_COLORS.shard,
            intensity: 1.7,
            pulse: 0.2,
            speed: 0.2,
          });
        default:
          return null;
      }
    });
    return { scene: root, materials: made, anchors: readAnchors(root) };
  }, [gltf, uniforms]);
  useEffect(() => () => materials.forEach((m: Material) => m.dispose()), [materials]);
  useEffect(() => {
    onAnchors?.(anchors);
    onReady?.();
  }, [anchors, onAnchors, onReady]);
  return <primitive object={scene} />;
}

export interface PackStageProps {
  /** Frozen time `t` (s): no drift, parallax or animation. */
  still?: number;
  grade?: Partial<BackdropGrade>;
  /** Stage anchors (pack pose, cardEmit, reveal slots) once the stage GLB is loaded. */
  onAnchors?: (anchors: StageAnchors) => void;
  onReady?: () => void;
  /** Camera push-in toward the target, 0..1 (about −10 % distance; legendary reveal). */
  push?: { current: number };
  /**
   * Camera re-aimed at the sealed tome and moved closer, 0..1 (read every frame). Phones: 1 while
   * the tome is sealed, eased to 0 as it opens (the reveal needs the full shot).
   */
  focus?: { current: number };
  /** Dev only: the modelled platform (pack-stage.glb) and sky plate instead of the painted stage. */
  modelled?: boolean;
  /** Tome, reveal cards and effects (WP-STORE), rendered with the stage's uniforms. */
  children?: (uniforms: BackdropUniforms, motion: number) => ReactNode;
}

function PaintedAnchors({ onAnchors }: { onAnchors?: (a: StageAnchors) => void }) {
  useEffect(() => onAnchors?.(paintedStageAnchors()), [onAnchors]);
  return null;
}

/**
 * The pack-opening stage (pack-opening.png): the painted rune platform, floating rocks and nebula
 * as 2.5D layers (PaintedStage; breathing runes and crystals, flowing nebula), motes and the
 * camera of the reference shot. The tome and the reveal are rendered by `children` (WP-STORE
 * owns the choreography; see the dev demo). The plate itself (painted/scene.webp) is the
 * no-WebGL fallback.
 */
export function PackStage({ still, grade, onAnchors, onReady, push, focus, modelled = false, children }: PackStageProps) {
  const settings = useQuality((s) => s.settings);
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const frozen = still !== undefined || prefersReducedMotion(reducedSetting);
  const motion = frozen ? 0 : 1;
  const uniforms = useMemo(() => createBackdropUniforms({ ...PACK_GRADE, ...grade }), [grade]);
  const skyOffset = useMemo<{ current: [number, number] }>(() => ({ current: [0, 0] }), []);
  useFrame((state) => {
    tickUniforms(uniforms, still ?? state.clock.elapsedTime, motion);
  });
  return (
    <>
      <BackdropCamera
        shot={PACK_SHOT}
        position={PACK_CAMERA.position}
        target={PACK_CAMERA.target}
        near={PACK_CAMERA.near}
        far={PACK_CAMERA.far}
        drift={frozen ? 0 : 0.08}
        parallax={frozen ? 0 : 0.25}
        offsetOut={skyOffset}
        push={push}
        focus={focus}
        focusPoint={PACK_FOCUS}
      />
      {modelled && (
        <Suspense fallback={null}>
          <SkyPlate
            url={settings.ambientFx ? skyPackUrl : skyPackLowUrl}
            plateAspect={PACK_CAMERA.referenceAspect}
            anchor={SKY_ANCHOR}
            parallax={skyOffset}
            fov={PACK_CAMERA.fov}
            animate={!frozen}
          />
        </Suspense>
      )}
      <Suspense fallback={null}>
        {modelled ? (
          <StageModel uniforms={uniforms} onAnchors={onAnchors} onReady={onReady} />
        ) : (
          <>
            <PaintedAnchors onAnchors={onAnchors} />
            <PaintedStage still={still} frozen={frozen} onReady={onReady} />
          </>
        )}
        {settings.ambientFx && (
          <Motes count={settings.particleBudget >= 4000 ? 140 : 80} center={[0, 5, 0]} extent={[14, 6, 8]} colors={['#FFD27A', '#7FF6FF', '#C08BFF']} uniforms={uniforms} />
        )}
        {children?.(uniforms, motion)}
      </Suspense>
      {modelled && <Vignette center={[0.5, 0.45]} strength={0.5} bottom={0.3} left={0.2} />}
    </>
  );
}
