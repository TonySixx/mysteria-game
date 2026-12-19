import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, ShaderMaterial, SpriteMaterial, SRGBColorSpace, type Mesh, type Sprite, type Texture } from 'three';
import { NEBULA_WISPS_URL, VOID_PLATE_ASPECT, VOID_PLATE_URL } from './environmentTextures';
import { wispPlacements, type WispPlacement } from './environmentLayout';

const PLATE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0); // screen-filling, at the far plane
}`;

// "Cover" fit of the painted plate (no stretching on any aspect), with a very slow drift.
const PLATE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float viewAspect;
uniform float imageAspect;
uniform float time;
uniform float brightness;
varying vec2 vUv;
void main() {
  vec2 uv = vUv - 0.5;
  float s = viewAspect / imageAspect;
  if (s > 1.0) uv.y /= s; else uv.x *= s;
  uv *= 0.955;
  uv += vec2(sin(time * 0.021), cos(time * 0.017)) * 0.012;
  vec3 c = texture2D(map, uv + 0.5).rgb * brightness;
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const srgb = (t: Texture | Texture[]) => {
  for (const tex of Array.isArray(t) ? t : [t]) tex.colorSpace = SRGBColorSpace;
};

/**
 * The void behind the platform: a painted nebula plate drawn first behind everything (render
 * band −100, never depth-tested), filling the view at any aspect, plus mid-depth nebula wisps
 * in world space (parallax against the plate when the camera moves).
 */
export function VoidBackdrop({ animate, wisps }: { animate: boolean; wisps: number }) {
  const plate = useTexture(VOID_PLATE_URL, srgb);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          map: { value: plate },
          viewAspect: { value: 16 / 9 },
          imageAspect: { value: VOID_PLATE_ASPECT },
          time: { value: 0 },
          brightness: { value: 1 },
        },
        vertexShader: PLATE_VERTEX,
        fragmentShader: PLATE_FRAGMENT,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    [plate],
  );
  useEffect(() => () => material.dispose(), [material]);
  const plateMesh = useRef<Mesh>(null);

  useFrame((state, dt) => {
    const mesh = plateMesh.current;
    if (!mesh) return;
    const u = (mesh.material as ShaderMaterial).uniforms;
    u.viewAspect.value = state.size.width / Math.max(1, state.size.height);
    if (animate) u.time.value += dt;
  });

  return (
    <>
      <mesh ref={plateMesh} frustumCulled={false} renderOrder={-100} material={material}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      {wisps > 0 && <NebulaWisps count={wisps} animate={animate} />}
    </>
  );
}

/** Offsets of the four cells of the 2×2 wisp sheet (texture v grows upward). */
const CELL_OFFSET: Record<WispPlacement['cell'], [number, number]> = { 0: [0, 0.5], 1: [0.5, 0.5], 2: [0, 0], 3: [0.5, 0] };

function NebulaWisps({ count, animate }: { count: number; animate: boolean }) {
  const sheet = useTexture(NEBULA_WISPS_URL, srgb);
  const placements = useMemo(() => wispPlacements(count), [count]);
  const materials = useMemo(
    () =>
      placements.map((p) => {
        const map = sheet.clone(); // shares the image source: one GPU upload
        map.repeat.set(0.5, 0.5);
        map.offset.set(...CELL_OFFSET[p.cell]);
        return new SpriteMaterial({ map, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: p.opacity, rotation: p.phase, toneMapped: false });
      }),
    [placements, sheet],
  );
  useEffect(
    () => () => {
      for (const m of materials) {
        m.map?.dispose();
        m.dispose();
      }
    },
    [materials],
  );
  const sprites = useRef<(Sprite | null)[]>([]);
  const t = useRef(0);

  useFrame((_, dt) => {
    if (!animate) return;
    t.current += dt;
    placements.forEach((p, i) => {
      const s = sprites.current[i];
      if (!s) return;
      (s.material as SpriteMaterial).rotation = p.phase + t.current * p.drift;
      s.position.y = p.position[1] + Math.sin(t.current * 0.05 + p.phase) * 0.6;
    });
  });

  return (
    <>
      {placements.map((p, i) => (
        <sprite
          key={i}
          ref={(s) => {
            sprites.current[i] = s;
          }}
          position={p.position}
          scale={[p.scale, p.scale, 1]}
          material={materials[i]}
          renderOrder={-50}
        />
      ))}
    </>
  );
}
