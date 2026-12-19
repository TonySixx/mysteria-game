import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, Mesh, SpriteMaterial, Vector3, type MeshBasicMaterial, type Sprite } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { useBloomActive } from '../post/postSettings';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { BOARD_MODELS } from '../assets/sets/board';
import { useModel } from '../assets/useModel';
import { AmbientMotes } from './AmbientMotes';
import { createEnvironmentClock, type EnvironmentClock } from './environmentClock';
import { MOTE_COUNTS, SHARD_COUNTS, WISP_COUNTS } from './environmentLayout';
import { getGlowSprite, withoutMipmaps } from './environmentTextures';
import { FloatingShards } from './FloatingShards';
import { VoidBackdrop } from './VoidBackdrop';

export interface BattlefieldEnvironmentProps {
  /** Calm everything that moves. Default: the player's reduced-motion setting. */
  reducedMotion?: boolean;
}

/**
 * The Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD): painted void, the floating platform
 * with its ruins, crystal spires and ley seam, floating shards and ambient motes. Static
 * decoration only: rune circles under units and hero→unit ley links belong to WP-BOARD.
 *
 * Materials are WP-RENDER's slot materials (`useModel`): baked stone as `M_Unlit`, gold inlay
 * `M_Gold`, rock `M_Rock` (COLOR_0), crystals `M_Crystal_*`, the seam `M_Ley_*` + `M_Glow`. No
 * lights of its own: the stage lighting comes from the match scene.
 *
 * Quality: `environmentLod` picks lod0/lod1 models; `ambientFx` (off on low) enables motes and
 * shard motion; low also gets fewer shards and wisps; high gets the 2048 px void plate. Textures
 * that are only magnified (floor, plate, wisps) carry no mipmaps. Mounted by WP-BOARD's MatchScene (lazy,
 * at world origin, under the match lights); it has its own Suspense boundaries per GLB.
 */
export function BattlefieldEnvironment({ reducedMotion }: BattlefieldEnvironmentProps) {
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const calm = reducedMotion ?? prefersReducedMotion(reducedSetting);
  const tier = useQuality((s) => s.tier);
  const settings = useQuality((s) => s.settings);
  const clock = useMemo(() => createEnvironmentClock(), []);
  const animate = !calm;
  const ambient = animate && settings.ambientFx;

  useFrame((_, dt) => {
    if (animate) clock.advance(dt);
  });

  return (
    <group name="battlefieldEnvironment">
      <Suspense fallback={null}>
        <VoidBackdrop animate={animate} wisps={WISP_COUNTS[tier]} hi={tier === 'high'} />
      </Suspense>
      <Suspense fallback={null}>
        <EnvironmentModel id={BOARD_MODELS.floor[settings.environmentLod]} clock={clock} magnified />
      </Suspense>
      <Suspense fallback={null}>
        <EnvironmentModel id={BOARD_MODELS.ruins[settings.environmentLod]} clock={clock} glows />
      </Suspense>
      <Suspense fallback={null}>
        <FloatingShards count={SHARD_COUNTS[tier]} animate={ambient} />
      </Suspense>
      {ambient && MOTE_COUNTS[tier] > 0 && <AmbientMotes count={MOTE_COUNTS[tier]} />}
    </group>
  );
}

/**
 * One environment GLB with its slot materials (useModel: this use's own prepared copy).
 * `magnified`: its painted maps are seen at about 1:1 or larger (the floor), so they skip the
 * mipmap chain (the floor texture is this GLB's own, used by nothing else).
 */
function EnvironmentModel({ id, clock, glows = false, magnified = false }: { id: string; clock: EnvironmentClock; glows?: boolean; magnified?: boolean }) {
  const model = useModel(id, { outlines: false });
  const bloom = useBloomActive();
  // before the first frame draws it (R3F renders after the layout phase), so no mip chain is built
  useLayoutEffect(() => {
    if (!magnified) return;
    model.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const map = (m as MeshBasicMaterial).map;
        if (map) withoutMipmaps(map);
      }
    });
  }, [model, magnified]);
  const anchors = useMemo(() => {
    model.scene.updateMatrixWorld(true);
    return Object.entries(model.anchors)
      .filter(([name]) => name.startsWith('spire'))
      .map(([, node]) => node.getWorldPosition(new Vector3()));
  }, [model]);
  return (
    <>
      <primitive object={model.scene} />
      {/* glow cards stand in for bloom on low only: over bloomed crystals they wash them flat */}
      {glows && !bloom && anchors.map((p, i) => <SpireGlow key={i} position={p} clock={clock} phase={i * 1.9} />)}
    </>
  );
}

/** Soft teal light card around a crystal spire tip, breathing slowly. */
function SpireGlow({ position, clock, phase }: { position: Vector3; clock: EnvironmentClock; phase: number }) {
  const sprite = useRef<Sprite>(null);
  const material = useMemo(
    () => new SpriteMaterial({ map: getGlowSprite(), color: new Color('#2EE6D6'), blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    const s = sprite.current;
    if (!s) return;
    const k = 0.5 + 0.5 * Math.sin(clock.time.value * 1.3 + phase);
    (s.material as SpriteMaterial).opacity = 0.42 + 0.2 * k;
    s.scale.setScalar(3.4 + 0.4 * k);
  });
  return <sprite ref={sprite} position={position} material={material} renderOrder={11} />;
}
