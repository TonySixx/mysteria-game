import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ShaderMaterial, type PerspectiveCamera, type Points } from 'three';
import { createRng } from '../../core/rng';
import { MOTE_VOLUME } from './environmentLayout';
import { getGlowSprite } from './environmentTextures';

const MOTE_COLORS = ['#2EE6D6', '#A64DFF', '#E83FCB', '#57D4FF', '#F3F0FF'];

const VERTEX = /* glsl */ `
attribute vec3 color;
attribute vec4 seed; // x: rise speed, y: phase, z: size, w: sway
uniform float time;
uniform float height;
uniform float pxScale;
varying vec3 vColor;
varying float vFade;
void main() {
  float y = mod(position.y + time * seed.x, height);
  vec3 p = vec3(position.x + sin(time * 0.4 + seed.y) * seed.w, ${MOTE_VOLUME.min[1].toFixed(2)} + y, position.z + cos(time * 0.33 + seed.y) * seed.w);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = seed.z * pxScale / -mv.z;
  float edge = y / height;
  vFade = smoothstep(0.0, 0.15, edge) * (1.0 - smoothstep(0.7, 1.0, edge)) * (0.65 + 0.35 * sin(time * 2.3 + seed.y * 7.0));
  vColor = color;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
varying vec3 vColor;
varying float vFade;
void main() {
  float a = texture2D(map, gl_PointCoord).a;
  gl_FragColor = vec4(vColor * a * vFade, 1.0);
  #include <colorspace_fragment>
}`;

/** Glowing arcane motes drifting up over and around the platform (ambient tiers only). */
export function AmbientMotes({ count }: { count: number }) {
  const { geometry, material } = useMemo(() => {
    const rng = createRng(0x307e5);
    const [x0, y0, z0] = MOTE_VOLUME.min;
    const [x1, y1, z1] = MOTE_VOLUME.max;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const seed = new Float32Array(count * 4);
    const c = new Color();
    for (let i = 0; i < count; i++) {
      pos.set([rng.range(x0, x1), rng.range(0, y1 - y0), rng.range(z0, z1)], i * 3);
      c.set(rng.pick(MOTE_COLORS));
      col.set([c.r, c.g, c.b], i * 3);
      seed.set([rng.range(0.12, 0.35), rng.range(0, 6.28), rng.range(0.06, 0.16), rng.range(0.1, 0.4)], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('seed', new BufferAttribute(seed, 4));
    const m = new ShaderMaterial({
      uniforms: { time: { value: 0 }, height: { value: y1 - y0 }, pxScale: { value: 800 }, map: { value: getGlowSprite() } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    return { geometry: g, material: m };
  }, [count]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const points = useRef<Points>(null);
  useFrame((state, dt) => {
    const p = points.current;
    if (!p) return;
    const u = (p.material as ShaderMaterial).uniforms;
    u.time.value += dt;
    const cam = state.camera as PerspectiveCamera;
    const fov = ((cam.fov ?? 30) * Math.PI) / 180;
    u.pxScale.value = (state.size.height * state.viewport.dpr) / (2 * Math.tan(fov / 2));
  });

  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} renderOrder={12} />;
}
