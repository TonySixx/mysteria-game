import { Html, OrbitControls, useTexture } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { Box3, MathUtils, SRGBColorSpace, Sphere, Vector3, type Object3D, type PerspectiveCamera, type Texture } from 'three';
import { getCardArtUrlOrPlaceholder } from '../../lib/cardAssets';
import { getCardArtFocus } from '../../lib/cardArtFocus';
import { useModelGltf } from '../../scene/assets/useModel';
import { createToonMaterial } from '../../scene/materials/toon';
import { glbMeta, inspectModel, OUTLINE_SUFFIX, resolveRarity, type ModelInfo, type ViewName, type ViewerOptions } from './inspect';
import { applyToggles, disposePrepared, prepareModel } from './prepare';

/** Card art shown on `M_Art` faces (any real card works; this one is centred and colourful). */
const SAMPLE_ART_KEY = 'fireElemental';
const SAMPLE_ART = getCardArtUrlOrPlaceholder(SAMPLE_ART_KEY, 1024);
const SAMPLE_FOCUS = getCardArtFocus(SAMPLE_ART_KEY);

const VIEW_ANGLES: Record<ViewName, { azimuth: number; elevation: number }> = {
  orbit: { azimuth: 32, elevation: 24 },
  front: { azimuth: 0, elevation: 8 },
  game: { azimuth: 0, elevation: 55 }, // match camera (ARCHITECTURE §6.4)
  top: { azimuth: 0, elevation: 89.5 },
};

function markSrgb(texture: Texture | Texture[]): void {
  for (const t of Array.isArray(texture) ? texture : [texture]) t.colorSpace = SRGBColorSpace;
}

/** Match lighting (ARCHITECTURE §6.7): warm key, teal/magenta rims, violet/slate fill. */
function MatchLights() {
  return (
    <>
      <hemisphereLight args={['#6B4FA8', '#2B2F45', 0.5]} />
      <directionalLight color="#FFE2B8" intensity={2.2} position={[3, 9, 6]} />
      <directionalLight color="#2EE6D6" intensity={0.8} position={[0, 2.5, 9]} />
      <directionalLight color="#E83FCB" intensity={0.8} position={[0, 2.5, -9]} />
    </>
  );
}

/** Board-stone disc under the model; lowered to the model's base for centre-pivot models (cards). */
function BoardDisc({ radius, y }: { radius: number; y: number }) {
  const material = useMemo(() => createToonMaterial({ color: '#B9BFD3', rim: null }), []);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={y - 0.002} material={material}>
      <circleGeometry args={[radius, 96]} />
    </mesh>
  );
}

function AnchorMarkers({ info, size }: { info: ModelInfo; size: number }) {
  return (
    <>
      {info.anchors.map((a) => (
        <group key={a.name} position={a.position}>
          <mesh renderOrder={70}>
            <octahedronGeometry args={[size, 0]} />
            <meshBasicMaterial color="#FFE14D" depthTest={false} transparent toneMapped={false} />
          </mesh>
          <Html center distanceFactor={undefined} style={{ pointerEvents: 'none' }}>
            <span
              style={{
                font: '11px/1 system-ui, sans-serif',
                color: '#FFE14D',
                whiteSpace: 'nowrap',
                textShadow: '0 0 3px #000',
                transform: 'translate(10px, -10px)',
                display: 'block',
              }}
            >
              {a.name.replace('anchor__', '')}
            </span>
          </Html>
        </group>
      ))}
    </>
  );
}

export interface ModelStageProps {
  id: string;
  options: ViewerOptions;
  onInfo(info: ModelInfo): void;
}

/** Renders one registered model with viewer materials, match lights, board disc and anchors. */
export function ModelStage({ id, options, onInfo }: ModelStageProps) {
  const gltf = useModelGltf(id);
  const art = useTexture(SAMPLE_ART, markSrgb);
  const rarity = resolveRarity(options.rarity, id, glbMeta(gltf.scene).asset);
  const side = options.side;
  const prepared = useMemo(
    () =>
      prepareModel(gltf.scene, {
        mode: options.mode,
        art,
        outlineWidthPx: 2,
        rarity,
        side,
        artShape: glbMeta(gltf.scene).category === 'card' ? 'roundRect' : 'circle',
        artFocus: SAMPLE_FOCUS,
      }),
    [gltf.scene, options.mode, art, rarity, side],
  );
  useEffect(() => () => disposePrepared(prepared), [prepared]);
  const info = useMemo(() => inspectModel(prepared), [prepared]);
  useEffect(() => onInfo(info), [info, onInfo]);
  useEffect(
    () =>
      applyToggles(prepared, {
        outlines: options.outlines,
        wireframe: options.wireframe,
      }),
    [prepared, options.outlines, options.wireframe],
  );

  const bounds = useMemo(() => {
    const box = new Box3();
    prepared.traverse((o: Object3D) => {
      if (!o.name.endsWith(OUTLINE_SUFFIX) && (o as { isMesh?: boolean }).isMesh) box.expandByObject(o);
    });
    return box.isEmpty() ? new Sphere(new Vector3(), 1) : box.getBoundingSphere(new Sphere());
  }, [prepared]);

  const getState = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);

  useEffect(() => {
    const camera = getState().camera as PerspectiveCamera;
    const { azimuth, elevation } = VIEW_ANGLES[options.view];
    const fov = 34;
    camera.fov = fov;
    const aspect = size.width / Math.max(1, size.height);
    const halfFov = MathUtils.degToRad(fov / 2);
    const fitV = bounds.radius / Math.sin(halfFov);
    const fitH = bounds.radius / Math.sin(Math.atan(Math.tan(halfFov) * aspect));
    const dist = Math.max(fitV, fitH) * 1.45;
    const az = MathUtils.degToRad(azimuth);
    const el = MathUtils.degToRad(elevation);
    const target = bounds.center.clone();
    camera.position.set(target.x + Math.sin(az) * Math.cos(el) * dist, target.y + Math.sin(el) * dist, target.z + Math.cos(az) * Math.cos(el) * dist);
    camera.near = Math.max(0.01, dist / 100);
    camera.far = dist * 20;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
  }, [bounds, getState, options.view, size.width, size.height]);

  return (
    <>
      <color attach="background" args={['#120F2E']} />
      <MatchLights />
      <BoardDisc radius={Math.max(2.4, bounds.radius * 2.2)} y={Math.min(0, info.minY)} />
      <primitive object={prepared} />
      {options.anchors && <AnchorMarkers info={info} size={Math.max(0.02, bounds.radius * 0.035)} />}
      <OrbitControls ref={controls} makeDefault enableDamping autoRotate={options.spin} autoRotateSpeed={1.2} />
    </>
  );
}
