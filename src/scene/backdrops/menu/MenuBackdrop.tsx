import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Quaternion, Vector3, type Group, type Material, type Object3D } from 'three';
import { useQuality } from '../../../quality/qualityStore';
import { prefersReducedMotion, useSettings } from '../../../settings/settingsStore';
import { useModel } from '../../assets/useModel';
import skyMenuUrl from '../../../assets/models/menu/sky-menu.webp';
import skyMenuLowUrl from '../../../assets/models/menu/sky-menu-low.webp';
import { BackdropCamera } from '../shared/BackdropCamera';
import {
  applyBackdropMaterials,
  type BackdropGrade,
  bakedMaterial,
  bakedMetalMaterial,
  createBackdropUniforms,
  emissiveMaterial,
  type BackdropUniforms,
} from '../shared/backdropMaterials';
import type { ShotSpec } from '../shared/framing';
import { arcRibbonGeometry, bandGlowMaterial, glowMaterial, streakMaterial } from '../shared/glow';
import { Motes } from '../shared/Motes';
import { SkyPlate } from '../shared/SkyPlate';
import { Vignette } from '../shared/Vignette';
import { crystalMaterial } from './crystalMaterial';
import { FloatingCards } from './FloatingCards';
import { CRYSTAL, MENU_CAMERA, MENU_CARDS, MENU_COLORS, MENU_GRADE, MENU_NODES, RING } from './menuSceneSpec';

export const MENU_SHOT: ShotSpec = {
  fov: MENU_CAMERA.fov,
  shift: MENU_CAMERA.shift,
  referenceAspect: MENU_CAMERA.referenceAspect,
  minHalfWidth: 10,
  focusDistance: MENU_CAMERA.position[2] - MENU_CAMERA.target[2],
};

/** Plate UV kept fixed when cover-fitting the sky: the dais / horizon point of menu.png. */
const SKY_ANCHOR = [0.6, 1 - 0.563] as const;

export interface MenuBackdropProps {
  /** Called once the sanctum model is on screen (cross-fade the static fallback out then). */
  onReady?: () => void;
  /** Frozen time `t` (s): no drift, parallax or animation (fallback renders, screenshots). */
  still?: number;
  showCards?: boolean;
  /** Grade override (dev viewer tuning). */
  grade?: Partial<BackdropGrade>;
}

function SanctumModel({ uniforms, lod, motion, onReady }: { uniforms: BackdropUniforms; lod: 'lod0' | 'lod1'; motion: number; onReady?: () => void }) {
  const gltf = useModel(lod === 'lod0' ? 'menu.sanctum' : 'menu.sanctum.lod1');
  const { scene, materials, crystal, ring } = useMemo(() => {
    const root = gltf.scene.clone(true);
    const made = applyBackdropMaterials(root, (slot, original) => {
      switch (slot) {
        case 'M_Unlit':
          return bakedMaterial(uniforms, original.map ?? null);
        case 'M_Gold':
          return bakedMetalMaterial(uniforms, { color: MENU_COLORS.gold, shine: 0.7 });
        case 'M_Emissive_Teal':
          return emissiveMaterial(uniforms, original.map ?? null, { color: MENU_COLORS.glyphTeal, intensity: 1.25, additive: true, pulse: 0.3, speed: 0.15 });
        case 'M_Emissive_Violet':
          return emissiveMaterial(uniforms, original.map ?? null, { color: MENU_COLORS.stripViolet, intensity: 1.3, additive: true, pulse: 0.25, speed: 0.1 });
        case 'M_Emissive_Gold':
          return emissiveMaterial(uniforms, original.map ?? null, { color: MENU_COLORS.ringGold, intensity: 1.2, additive: true, pulse: 0.2, speed: 0.12 });
        case 'M_Emissive_Magenta':
          return emissiveMaterial(uniforms, null, { color: MENU_COLORS.blossom, intensity: 1.15, pulse: 0.15, speed: 0.2 });
        case 'M_Crystal_Cyan':
          return emissiveMaterial(uniforms, null, { color: MENU_COLORS.lamp, intensity: 1.0, pulse: 0.2, speed: 0.25 });
        case 'M_Crystal_Teal':
          return crystalMaterial(uniforms, { deep: MENU_COLORS.crystalDeep, mid: MENU_COLORS.crystalMid, bright: MENU_COLORS.crystalBright, halfHeight: CRYSTAL.height / 2, intensity: 1.0 });
        default:
          return null;
      }
    });
    const byName = (n: string): Object3D | undefined => root.getObjectByName(n) ?? undefined;
    const ringParts = [byName(MENU_NODES.ring), byName(MENU_NODES.ringGlyphs)].filter((o): o is Object3D => !!o);
    return {
      scene: root,
      materials: made,
      crystal: byName(MENU_NODES.crystal),
      ring: ringParts.map((o) => ({ node: o, base: o.quaternion.clone() })),
    };
  }, [gltf, uniforms]);

  useEffect(() => () => materials.forEach((m: Material) => m.dispose()), [materials]);
  useEffect(() => {
    onReady?.();
  }, [onReady]);

  const spin = useMemo(() => new Quaternion(), []);
  const up = useMemo(() => new Vector3(0, 1, 0), []);
  useFrame(() => {
    const t = uniforms.uTime.value * motion;
    if (crystal) crystal.position.y = CRYSTAL.center[1] + Math.sin((t * 2 * Math.PI) / CRYSTAL.bobPeriod) * CRYSTAL.bob;
    spin.setFromAxisAngle(up, (t * 2 * Math.PI) / RING.period);
    for (const r of ring) r.node.quaternion.copy(r.base).multiply(spin);
  });

  return <primitive object={scene} />;
}

/** Light around the crystal: halo, glow pool on the dais, swirling light streaks. */
function CrystalLight({ uniforms, motion, streaks }: { uniforms: BackdropUniforms; motion: number; streaks: boolean }) {
  const mats = useMemo(
    () => ({
      halo: glowMaterial('#19C6C9', 0.3, uniforms, 0.15, CRYSTAL.pulsePeriod),
      haloWide: glowMaterial('#1E9FB0', 0.06, uniforms, 0.1, CRYSTAL.pulsePeriod * 1.7),
      pool: glowMaterial('#0FA8B8', 0.45, uniforms, 0.2, CRYSTAL.pulsePeriod),
      band: bandGlowMaterial('#1C8FB8', 0.32, uniforms, 0.2, 5),
      streak: streakMaterial('#7FF6FF', 1.8, uniforms, 0.12, 1),
    }),
    [uniforms],
  );
  const arcs = useMemo(
    () => [
      { geo: arcRibbonGeometry(4.9, 0.07, 0, Math.PI * 1.2), tilt: [1.2, 0.2, 0.3] as const, speed: 0.35 },
      { geo: arcRibbonGeometry(5.6, 0.05, 2, Math.PI * 0.9), tilt: [1.45, -0.35, 0] as const, speed: -0.25 },
      { geo: arcRibbonGeometry(2.6, 0.05, 1, Math.PI * 1.4), tilt: [1.57, 0, 0] as const, speed: 0.6 },
    ],
    [],
  );
  // teal light washing the two rune bands of the dais (radius, width, height)
  const bands = useMemo(() => [arcRibbonGeometry(4.0, 1.25, 0, Math.PI * 2, 96), arcRibbonGeometry(6.35, 2.0, 0, Math.PI * 2, 128)], []);
  const bandY = [0.72, 0.4];
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      arcs.forEach((a) => a.geo.dispose());
      bands.forEach((b) => b.dispose());
    },
    [mats, arcs, bands],
  );
  const spinners = useRef<(Group | null)[]>([]);
  useFrame(() => {
    const t = uniforms.uTime.value * motion;
    arcs.forEach((a, i) => {
      const g = spinners.current[i];
      if (g) g.rotation.z = t * a.speed;
    });
  });
  const c = CRYSTAL.center;
  return (
    <group>
      <Billboard position={[c[0], c[1] - 0.6, c[2] - 0.5]}>
        <mesh material={mats.haloWide} renderOrder={2}>
          <planeGeometry args={[22, 22]} />
        </mesh>
        <mesh material={mats.halo} renderOrder={3}>
          <planeGeometry args={[11, 13]} />
        </mesh>
      </Billboard>
      <mesh material={mats.pool} position={[0, 1.34, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4}>
        <planeGeometry args={[5.5, 5.5]} />
      </mesh>
      {bands.map((geo, i) => (
        <mesh key={i} geometry={geo} material={mats.band} position={[0, bandY[i], 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4} />
      ))}
      {streaks &&
        arcs.map((a, i) => (
          <group key={i} position={[c[0], i === 2 ? 1.6 : c[1] - 0.8, c[2]]} rotation={a.tilt as unknown as [number, number, number]}>
            <group ref={(g) => void (spinners.current[i] = g)}>
              <mesh geometry={a.geo} material={mats.streak} renderOrder={6} />
            </group>
          </group>
        ))}
    </group>
  );
}

/**
 * The 2.0 main-menu backdrop (menu.png): painted sky, the baked ruined sanctum, the hovering
 * crystal with its orbiting runestone ring, floating cards and drifting motes. Mount inside
 * the shared CanvasHost. The sky shows as soon as its 100 kB plate arrives; the sanctum GLB
 * suspends separately and calls `onReady` when it is on screen.
 */
export function MenuBackdrop({ onReady, still, showCards = true, grade }: MenuBackdropProps) {
  const settings = useQuality((s) => s.settings);
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const reduced = prefersReducedMotion(reducedSetting);
  const frozen = still !== undefined || reduced;
  const motion = frozen ? 0 : 1;
  const uniforms = useMemo(() => createBackdropUniforms({ ...MENU_GRADE, ...grade }), [grade]);
  const skyOffset = useRef<[number, number]>([0, 0]);

  useFrame((state) => {
    uniforms.uTime.value = still ?? state.clock.elapsedTime;
    uniforms.uMotion.value = motion;
  });

  return (
    <>
      <BackdropCamera
        shot={MENU_SHOT}
        position={MENU_CAMERA.position}
        target={MENU_CAMERA.target}
        near={MENU_CAMERA.near}
        far={MENU_CAMERA.far}
        drift={frozen ? 0 : 0.12}
        parallax={frozen ? 0 : 0.35}
        offsetOut={skyOffset}
      />
      <Suspense fallback={null}>
        <SkyPlate
          url={settings.ambientFx ? skyMenuUrl : skyMenuLowUrl}
          plateAspect={MENU_CAMERA.referenceAspect}
          anchor={SKY_ANCHOR}
          parallax={skyOffset}
          fov={MENU_CAMERA.fov}
          animate={!frozen}
        />
      </Suspense>
      <Suspense fallback={null}>
        <SanctumModel uniforms={uniforms} lod={settings.environmentLod} motion={motion} onReady={onReady} />
        <CrystalLight uniforms={uniforms} motion={motion} streaks={settings.ambientFx} />
        {showCards && <FloatingCards cards={MENU_CARDS} uniforms={uniforms} motion={motion} />}
        {settings.ambientFx && (
          <Motes
            count={settings.particleBudget >= 4000 ? 160 : 90}
            center={[1, 6, -2]}
            extent={[16, 6, 12]}
            colors={['#7FF6FF', '#E86BFF', '#FFD27A']}
            uniforms={uniforms}
          />
        )}
      </Suspense>
      <Vignette center={[0.62, 0.56]} strength={0.55} bottom={0.45} left={0.25} />
    </>
  );
}
