import { useEffect, useMemo } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ShaderMaterial } from 'three';
import type { BackdropUniforms } from './backdropMaterials';

export interface MotesProps {
  count: number;
  /** Box the motes live in: centre and half extents (world units). */
  center: readonly [number, number, number];
  extent: readonly [number, number, number];
  colors: readonly string[];
  /** Point size in px at 1 m (scaled by distance). */
  size?: number;
  /** Rise speed (m/s). */
  rise?: number;
  uniforms: BackdropUniforms;
  seed?: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Drifting light motes: one draw call, motion in the vertex shader, deterministic layout. */
export function Motes({ count, center, extent, colors, size = 90, rise = 0.25, uniforms, seed = 7 }: MotesProps) {
  const geometry = useMemo(() => {
    const rnd = mulberry32(seed);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const rnd4 = new Float32Array(count * 4);
    const c = new Color();
    for (let i = 0; i < count; i++) {
      pos[i * 3] = center[0] + (rnd() * 2 - 1) * extent[0];
      pos[i * 3 + 1] = center[1] + (rnd() * 2 - 1) * extent[1];
      pos[i * 3 + 2] = center[2] + (rnd() * 2 - 1) * extent[2];
      c.set(colors[Math.floor(rnd() * colors.length)] ?? '#ffffff');
      col.set([c.r, c.g, c.b], i * 3);
      rnd4.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('aRnd', new BufferAttribute(rnd4, 4));
    return g;
  }, [count, center, extent, colors, seed]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: uniforms.uTime,
          uMotion: uniforms.uMotion,
          uSize: { value: size },
          uRise: { value: rise },
          uHeight: { value: extent[1] * 2 },
          uBase: { value: center[1] - extent[1] },
        },
        vertexShader: /* glsl */ `
          attribute vec4 aRnd;
          attribute vec3 color;
          uniform float uTime; uniform float uMotion; uniform float uSize; uniform float uRise; uniform float uHeight; uniform float uBase;
          varying vec3 vColor; varying float vFade;
          void main() {
            float t = uTime * uMotion;
            vec3 p = position;
            float rise = mod(position.y - uBase + t * uRise * (0.5 + aRnd.x), uHeight);
            p.y = uBase + rise;
            p.x += sin(t * (0.3 + aRnd.y * 0.5) + aRnd.z * 6.2831) * 0.35;
            p.z += cos(t * (0.25 + aRnd.w * 0.4) + aRnd.x * 6.2831) * 0.35;
            vFade = smoothstep(0.0, 0.15, rise / uHeight) * (1.0 - smoothstep(0.8, 1.0, rise / uHeight));
            vFade *= 0.55 + 0.45 * sin(t * (1.0 + aRnd.w * 2.0) + aRnd.y * 6.2831);
            vColor = color;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = uSize * (0.4 + aRnd.z * 0.8) / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor; varying float vFade;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float a = pow(max(1.0 - r, 0.0), 2.0);
            gl_FragColor = vec4(vColor * a * vFade * 1.8, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: true,
      }),
    [uniforms, size, rise, extent, center],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  if (count <= 0) return null;
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={10} />;
}
