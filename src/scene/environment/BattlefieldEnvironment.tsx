import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, SpriteMaterial, Vector3, type Sprite } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { BOARD_MODELS } from '../assets/sets/board';
import { useModel } from '../assets/useModel';
import { AmbientMotes } from './AmbientMotes';
import { applyEnvironmentMaterials, createEnvironmentClock, type EnvironmentClock } from './environmentMaterials';
import { MOTE_COUNTS, SHARD_COUNTS, WISP_COUNTS } from './environmentLayout';
import { getGlowSprite } from './environmentTextures';
import { FloatingShards } from './FloatingShards';
import { VoidBackdrop } from './VoidBackdrop';

export interface BattlefieldEnvironmentProps {
  /** Calm everything that moves (settings → reduced motion). */
  reducedMotion?: boolean;
}

/**
 * The Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD): painted void, the floating platform
 * with its ruins, crystal spires and ley seam, floating shards and ambient motes. Static
 * decoration only: rune circles under units and hero→unit ley links belong to WP-BOARD.
 *
 * Quality: `environmentLod` picks lod0/lod1 models; `ambientFx` (off on low) enables motes and
 * shard motion; low also gets fewer shards and wisps. Mount it once inside the match scene
 * instead of the placeholder table; it suspends while its GLBs load (own Suspense boundaries).
 */
export function BattlefieldEnvironment({ reducedMotion = false }: BattlefieldEnvironmentProps) {
  const tier = useQuality((s) => s.tier);
  const settings = useQuality((s) => s.settings);
  const clock = useMemo(() => createEnvironmentClock(), []);
  const animate = !reducedMotion;
  const ambient = animate && settings.ambientFx;

  useFrame((_, dt) => {
    if (animate) clock.advance(dt);
  });

  return (
    <group name="battlefieldEnvironment">
      <Suspense fallback={null}>
        <VoidBackdrop animate={animate} wisps={WISP_COUNTS[tier]} />
      </Suspense>
      <Suspense fallback={null}>
        <EnvironmentModel id={BOARD_MODELS.floor[settings.environmentLod]} clock={clock} />
      </Suspense>
      <Suspense fallback={null}>
        <EnvironmentModel id={BOARD_MODELS.ruins[settings.environmentLod]} clock={clock} glows />
      </Suspense>
      <Suspense fallback={null}>
        <FloatingShards count={SHARD_COUNTS[tier]} clock={clock} animate={ambient} />
      </Suspense>
      {ambient && MOTE_COUNTS[tier] > 0 && <AmbientMotes count={MOTE_COUNTS[tier]} />}
    </group>
  );
}

/** One environment GLB with its runtime materials (a clone: the cached GLTF stays untouched). */
function EnvironmentModel({ id, clock, glows = false }: { id: string; clock: EnvironmentClock; glows?: boolean }) {
  const gltf = useModel(id);
  const { root, dispose, anchors } = useMemo(() => {
    const r = gltf.scene.clone(true);
    const found: Vector3[] = [];
    r.updateMatrixWorld(true);
    r.traverse((o) => {
      if (o.name.startsWith('anchor__spire')) found.push(o.getWorldPosition(new Vector3()));
    });
    return { root: r, dispose: applyEnvironmentMaterials(r, clock), anchors: found };
  }, [gltf, clock]);
  useEffect(() => dispose, [dispose]);
  return (
    <>
      <primitive object={root} />
      {glows && anchors.map((p, i) => <SpireGlow key={i} position={p} clock={clock} phase={i * 1.9} />)}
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
