import { useFrame, useLoader } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { PlaneGeometry, TextureLoader, Vector3 } from 'three';
import sceneUrl from '../../../assets/models/pack/painted/scene.webp';
import mapsUrl from '../../../assets/models/pack/painted/maps.webp';
import fillUrl from '../../../assets/models/pack/painted/skyfill.webp';
import { markSrgb, noMips, setUniform } from '../shared/backdropRuntime';
import { createStageUniforms, LAYER_DISTANCE, layerPlacement, referenceFrame, stageLayerMaterial, viewDistance, type StageLayer } from './paintedStageMaterials';
import { STAGE_ANCHORS } from './packSpec';

const URLS = [sceneUrl, mapsUrl, fillUrl];
const LAYERS: readonly StageLayer[] = ['sky', 'rocks', 'stage'];

export interface PaintedStageProps {
  /** Frozen time (s): no nebula flow, no breathing (reduced motion, stills). */
  still?: number;
  frozen?: boolean;
  onReady?: () => void;
}

/** The painted rune platform, rocks and nebula of pack-opening.png (see paintedStage.ts). */
export function PaintedStage({ still, frozen = false, onReady }: PaintedStageProps) {
  const [scene, maps, fill] = useLoader(TextureLoader, URLS);
  const uniforms = useMemo(() => createStageUniforms(), []);
  const frame = useMemo(() => referenceFrame(), []);
  const geometry = useMemo(() => new PlaneGeometry(1, 1), []);
  const layers = useMemo(() => {
    const tex = { scene: noMips(markSrgb(scene)), maps: noMips(maps), fill: markSrgb(fill) };
    const stageDistance = viewDistance(new Vector3(...STAGE_ANCHORS.pack.position));
    return LAYERS.map((layer, i) => ({
      layer,
      order: -40 + i,
      material: stageLayerMaterial(layer, tex, uniforms),
      ...layerPlacement(layer === 'stage' ? stageDistance : LAYER_DISTANCE[layer]),
    }));
  }, [scene, maps, fill, uniforms]);
  useEffect(
    () => () => {
      layers.forEach((l) => l.material.dispose());
      geometry.dispose();
    },
    [layers, geometry],
  );
  useEffect(() => onReady?.(), [onReady]);
  useFrame((state) => {
    setUniform(uniforms.uTime, still ?? state.clock.elapsedTime);
    setUniform(uniforms.uMotion, frozen ? 0 : 1);
  });
  return (
    <group position={frame.eye} quaternion={frame.quaternion}>
      {layers.map((l) => (
        <mesh key={l.layer} geometry={geometry} material={l.material} position={l.position} scale={l.scale} renderOrder={l.order} frustumCulled={false} />
      ))}
    </group>
  );
}
