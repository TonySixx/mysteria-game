import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, ShaderMaterial, SpriteMaterial, SRGBColorSpace, type Mesh, type Sprite, type Texture } from 'three';
import { NEBULA_WISPS_URL, VOID_PLATE_ASPECT, VOID_PLATE_HI_URL, VOID_PLATE_URL, withoutMipmaps } from './environmentTextures';
import { wispPlacements, type WispPlacement } from './environmentLayout';

const PLATE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0); // screen-filling, at the far plane
}`;

// "Cover" fit of the painted plate (no stretching on any aspect), with a very slow drift, a
// sparse field of twinkling stars over it (resolution independent, so a small plate stays crisp
// where it matters), and toward the corners a saturated violet haze lift with fine star dust
// (reference battlefield.png: its corners are the brightest, most saturated void), kept from
// clipping by a light vignette at the very edge.
const PLATE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float viewAspect;
uniform float imageAspect;
uniform float time;
uniform float brightness;
uniform float vignette;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// One star in a few percent of the grid cells; radius in cell units (~1.2-1.6 px at 1080p).
vec3 stars(vec2 p, float cells, float density, float radius) {
  vec2 g = p * cells;
  vec2 cell = floor(g);
  float h = hash(cell);
  if (h < 1.0 - density) return vec3(0.0);
  float k = (h - (1.0 - density)) / density; // 0..1: brightness rank within the visible stars
  vec2 d = fract(g) - (vec2(hash(cell + 7.13), hash(cell + 3.71)) * 0.6 + 0.2);
  float core = exp(-dot(d, d) / (radius * radius));
  float twinkle = 0.65 + 0.35 * sin(time * (0.6 + 2.2 * hash(cell + 1.7)) + h * 61.0);
  vec3 tint = mix(vec3(0.72, 0.86, 1.0), vec3(1.0, 0.78, 1.0), hash(cell + 9.2));
  return tint * core * (0.25 + 0.95 * k * k) * twinkle;
}
void main() {
  vec2 uv = vUv - 0.5;
  float s = viewAspect / imageAspect;
  if (s > 1.0) uv.y /= s; else uv.x *= s;
  uv *= 0.955;
  uv += vec2(sin(time * 0.021), cos(time * 0.017)) * 0.012;
  vec3 c = texture2D(map, uv + 0.5).rgb * brightness;
  vec2 sp = (uv + 0.5) * vec2(imageAspect, 1.0);
  vec2 q = (vUv - 0.5) * 2.0;
  float r = length(q * vec2(1.0, 0.9));
  float corner = smoothstep(0.45, 1.3, r);
  // corner haze: lift, lean blue-violet (less green), more saturation
  c = c * (1.0 + 0.8 * corner) + vec3(0.03, 0.014, 0.12) * corner;
  c.g *= 1.0 - 0.15 * corner;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, 1.0 + 0.35 * corner), 0.0);
  c += stars(sp, 90.0, 0.035, 0.1) + stars(sp + 0.37, 46.0, 0.018, 0.065) * 1.4;
  c += stars(sp + 0.71, 170.0, 0.1, 0.16) * (0.3 + 0.55 * corner); // fine star dust
  c *= 1.0 - vignette * smoothstep(1.05, 1.5, r);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** Painted colour, magnified only: sRGB, no mipmaps (see withoutMipmaps). */
const srgb = (t: Texture | Texture[]) => {
  for (const tex of Array.isArray(t) ? t : [t]) {
    tex.colorSpace = SRGBColorSpace;
    withoutMipmaps(tex);
  }
};

/**
 * The void behind the platform: a painted nebula plate drawn first behind everything (render
 * band −100, never depth-tested), filling the view at any aspect, with procedural stars and a
 * corner vignette, plus mid-depth nebula wisps in world space (parallax against the plate when
 * the camera moves). `hi` picks the 2048 px plate (high tier).
 */
export function VoidBackdrop({ animate, wisps, hi = false }: { animate: boolean; wisps: number; hi?: boolean }) {
  const plate = useTexture(hi ? VOID_PLATE_HI_URL : VOID_PLATE_URL, srgb);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          map: { value: plate },
          viewAspect: { value: 16 / 9 },
          imageAspect: { value: VOID_PLATE_ASPECT },
          time: { value: 0 },
          brightness: { value: 1 },
          vignette: { value: 0.2 },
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
