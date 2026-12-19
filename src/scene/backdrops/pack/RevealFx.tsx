import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, ShaderMaterial, Vector3, type Group, type Mesh } from 'three';
import type { Rarity } from '../../../domain/types';
import type { BackdropUniforms } from '../shared/backdropMaterials';
import { setPosition, setRotation, setScale3, setUniform } from '../shared/backdropRuntime';
import { arcRibbonGeometry, glowMaterial, streakMaterial } from '../shared/glow';
import { BURST_LOOK, PACK_COLORS, STAGE_FLOOR_Y } from './packSpec';

/** Sunburst behind a card: angular rays + core glow, slowly turning. */
function burstMaterial(uniforms: BackdropUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(PACK_COLORS.burst) }, uTime: uniforms.uTime, uMotion: uniforms.uMotion, uStrength: { value: 1 }, uRays: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uMotion; uniform float uStrength; uniform float uRays;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float t = uTime * uMotion;
        float rays = pow(abs(sin(a * 7.0 + t * 0.08)), 6.0) + 0.7 * pow(abs(sin(a * 13.0 - t * 0.05 + 1.3)), 10.0) + 0.45 * pow(abs(sin(a * 23.0 + t * 0.03 + 0.7)), 16.0);
        rays *= 0.45 + 0.55 * smoothstep(-0.7, 0.5, p.y);   // stronger upward, like the reference
        float fall = pow(max(1.0 - r, 0.0), 1.35);
        float core = pow(max(1.0 - r * 2.2, 0.0), 2.0);
        vec3 col = uColor * (uRays * rays * fall * 1.05 + core * 1.25 + fall * 0.22) * uStrength;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
}

/** Rune ribbon streaming out of the tome: broad translucent teal band, light edges, diamond rune marks, growing with `uGrow`. */
function ribbonArcMaterial(uniforms: BackdropUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uMotion: uniforms.uMotion, uColor: { value: new Color('#2FD9D2') }, uMark: { value: new Color('#E6FFFB') }, uGrow: { value: 1 }, uMarks: { value: 9 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uMotion; uniform vec3 uColor; uniform vec3 uMark; uniform float uGrow; uniform float uMarks;
      varying vec2 vUv;
      void main() {
        if (vUv.x > uGrow) discard;
        float u = vUv.x * uMarks - uTime * uMotion * 0.35;
        vec2 c = vec2(abs(fract(u) - 0.5) * 2.0, abs(vUv.y - 0.5) * 2.0);
        float d = (c.x * 0.9 + c.y * 1.1) * 1.35;
        float mark = smoothstep(0.62, 0.52, d) - smoothstep(0.42, 0.32, d) * 0.75; // diamond outline + faint fill
        float edge = smoothstep(0.72, 0.95, c.y);
        vec3 col = uColor * (0.8 + 0.5 * edge) + uMark * mark * 0.9;
        float a = (0.38 + 0.45 * edge + 0.5 * mark) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(uGrow, uGrow - 0.15, vUv.x) * (1.0 - smoothstep(0.96, 1.0, c.y));
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** Torn cover piece (steel-blue, light rim) or page strip (parchment): jagged shard. */
function shardMaterial(color = '#3B5596', rim = '#B9CCF2'): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uRim: { value: new Color(rim) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform vec3 uRim;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float jag = 0.32 + 0.08 * sin(atan(p.y, p.x) * 5.0) + 0.05 * sin(atan(p.y, p.x) * 11.0);
        float d = max(abs(p.x) * 1.15 + abs(p.y) * 0.85, 0.0);
        if (d > jag) discard;
        vec3 col = mix(uColor, uRim, smoothstep(jag - 0.06, jag - 0.01, d)) * (0.85 + 0.3 * vUv.y);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: DoubleSide,
    toneMapped: false,
  });
}

/** Flat ribbon along a smooth curve through `points`, its width turned toward the camera (+z) with a gentle twist. */
function sweepRibbonGeometry(points: readonly (readonly [number, number, number])[], width: number, segments = 64): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(p[0], p[1], p[2])));
  const pos = new Float32Array((segments + 1) * 2 * 3);
  const uv = new Float32Array((segments + 1) * 2 * 2);
  const index: number[] = [];
  const p = new Vector3();
  const t = new Vector3();
  const side = new Vector3();
  const facing = new Vector3(0, 0, 1);
  for (let i = 0; i <= segments; i += 1) {
    const f = i / segments;
    curve.getPointAt(f, p);
    curve.getTangentAt(f, t);
    side.crossVectors(t, facing).normalize().applyAxisAngle(t, Math.sin(f * Math.PI * 1.6) * 0.55);
    const w = width * 0.5 * (0.55 + 0.45 * Math.sin(Math.min(1, f * 1.25) * Math.PI * 0.5));
    pos.set([p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w], i * 6);
    uv.set([f, 0, f, 1], i * 4);
    if (i < segments) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** Ribbon paths relative to the tome (world units, three axes), and torn-cover shards (direction, phase, size). */
const RIBBON_PATHS: readonly { width: number; marks: number; points: readonly (readonly [number, number, number])[] }[] = [
  // two broad rune ribbons curling out of the torn top edge in an S (pack-opening.png)
  { width: 0.55, marks: 9, points: [[-0.7, 0.9, -0.7], [-1.3, 1.35, -0.4], [-1.95, 1.35, 0.1], [-2.25, 1.8, 0.2], [-1.95, 2.3, -0.1], [-2.4, 2.7, -0.5]] },
  { width: 0.55, marks: 9, points: [[0.7, 0.95, -0.7], [1.35, 1.4, -0.3], [2.0, 1.45, 0.1], [2.3, 1.95, 0.1], [2.0, 2.4, -0.2], [2.5, 2.8, -0.6]] },
];
const SHARDS: readonly { dir: readonly [number, number]; phase: number; size: number; page?: boolean }[] = [
  { dir: [-0.5, 0.3], phase: 0.08, size: 0.5, page: true },
  { dir: [0.55, 0.2], phase: 0.45, size: 0.46, page: true },
  { dir: [0.1, 0.4], phase: 0.72, size: 0.4, page: true },
  { dir: [-0.15, -0.2], phase: 0.28, size: 0.36, page: true },
  { dir: [-0.9, 0.2], phase: 0.0, size: 0.42 },
  { dir: [0.7, 0.1], phase: 0.37, size: 0.36 },
  { dir: [-0.3, -0.1], phase: 0.61, size: 0.3 },
  { dir: [0.35, 0.3], phase: 0.18, size: 0.26 },
  { dir: [-1.3, 0.4], phase: 0.82, size: 0.22 },
  { dir: [1.2, -0.2], phase: 0.5, size: 0.24 },
];

export interface RevealFxProps {
  uniforms: BackdropUniforms;
  motion: number;
  /** Tome position (world), centre slot and side slot positions (world). */
  pack: Vector3;
  centre: Vector3;
  sides: readonly Vector3[];
  /** Centre sunburst + halo, 0..1. */
  burst: number;
  /** Rarity look of the burst (colour, rays: gold for legendary, amethyst for epic, weak for rare/common). */
  burstRarity?: Rarity;
  /** Overrides the burst colour. */
  burstColor?: string;
  /** Light pouring out of the opened tome (beam + floor pool), 0..1. */
  tome: number;
  /** Rune ribbons streaming out of the tome to both sides, 0..1. */
  ribbons?: number;
  /** Teal swirl around each side slot, 0..1 (index = side). */
  swirls?: readonly number[];
}

/**
 * Light of the reveal (pack-opening.png): golden god-rays behind the centre card, a teal-white
 * burst rising from the opened tome (rays, flare, column, floor pool), broad rune ribbons sweeping
 * out around the cards, torn cover pieces drifting up, teal swirls around the side cards. Every
 * part is driven on its own (0..1) so the choreography can escalate per card.
 */
export function RevealFx({ uniforms, motion, pack, centre, sides, burst, burstRarity = 'legendary', burstColor, tome, ribbons = 0, swirls = [] }: RevealFxProps) {
  const look = BURST_LOOK[burstRarity];
  const color = burstColor ?? look.color;
  const mats = useMemo(
    () => ({
      burst: burstMaterial(uniforms),
      tomeBurst: burstMaterial(uniforms),
      halo: glowMaterial(color, 0.5, uniforms, 0.12, 3),
      flare: glowMaterial(PACK_COLORS.tomeFlare, 1.4, uniforms, 0.15, 2.2),
      beam: glowMaterial(PACK_COLORS.packLight, 1.1, uniforms, 0.2, 2),
      pool: glowMaterial(PACK_COLORS.packLight, 0.6, uniforms, 0.2, 2.5),
      swirl: streakMaterial('#6FF3FF', 1.5, uniforms, 0.22, 1),
      ribbons: RIBBON_PATHS.map(() => ribbonArcMaterial(uniforms)),
      shard: shardMaterial(),
      page: shardMaterial('#E9DDB8', '#FFF6DC'),
    }),
    [uniforms, color],
  );
  const geos = useMemo(
    () => ({
      swirls: [arcRibbonGeometry(2.3, 0.1, 0, Math.PI * 1.3, 64), arcRibbonGeometry(2.3, 0.1, Math.PI, Math.PI * 1.3, 64)],
      ribbons: RIBBON_PATHS.map((r) => sweepRibbonGeometry(r.points, r.width)),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const m of [mats.burst, mats.tomeBurst, mats.halo, mats.flare, mats.beam, mats.pool, mats.swirl, mats.shard, mats.page, ...mats.ribbons]) m.dispose();
      for (const g of [...geos.swirls, ...geos.ribbons]) g.dispose();
    },
    [mats, geos],
  );
  const burstMat = mats.burst;
  const tomeMat = mats.tomeBurst;
  const ribbonMats = mats.ribbons;
  useEffect(() => {
    setUniform(burstMat.uniforms.uColor, new Color(color));
    setUniform(burstMat.uniforms.uRays, look.rays);
    setUniform(burstMat.uniforms.uStrength, burst);
  }, [burstMat, color, look.rays, burst]);
  useEffect(() => {
    setUniform(tomeMat.uniforms.uColor, new Color(PACK_COLORS.tomeBurst));
    setUniform(tomeMat.uniforms.uRays, 1);
    setUniform(tomeMat.uniforms.uStrength, tome * 1.1);
  }, [tomeMat, tome]);
  useEffect(() => {
    ribbonMats.forEach((m, i) => {
      setUniform(m.uniforms.uGrow, Math.min(1, ribbons * 1.15));
      setUniform(m.uniforms.uMarks, RIBBON_PATHS[i].marks);
    });
  }, [ribbonMats, ribbons]);
  const spin = useRef<(Group | null)[]>([]);
  const shards = useRef<(Mesh | null)[]>([]);
  useFrame(() => {
    const t = uniforms.uTime.value * motion;
    spin.current.forEach((g, i) => {
      if (g) setRotation(g, 0, 0, t * (i % 2 ? -0.5 : 0.6) + i);
    });
    shards.current.forEach((m, i) => {
      if (!m) return;
      const s = SHARDS[i];
      const k = motion > 0 ? (t * 0.16 + s.phase) % 1 : s.phase;
      const life = Math.sin(Math.PI * Math.min(1, k * 1.1));
      setPosition(m, pack.x + s.dir[0] * (0.4 + 1.5 * k), pack.y + 0.7 + 2.8 * k, pack.z + s.dir[1] * k + 0.4);
      setRotation(m, 0.4 + t * 0.7 + i, t * 0.9 + i * 1.7, t * 0.5 + i);
      const size = s.size * 1.3 * life * Math.min(1, tome * 1.5);
      setScale3(m, s.page ? size * 0.35 : size, size, size);
    });
  });
  const halo = burst * look.halo;
  return (
    <group>
      {burst > 0.001 && (
        <mesh material={mats.burst} position={[centre.x, centre.y + 0.6, centre.z - 1.4]} scale={[21, 17, 1]} renderOrder={2}>
          <planeGeometry />
        </mesh>
      )}
      {halo > 0.001 && (
        <Billboard position={[centre.x, centre.y, centre.z - 0.5]}>
          <mesh material={mats.halo} scale={[7.5 * halo, 8.5 * halo, 1]} renderOrder={3}>
            <planeGeometry />
          </mesh>
        </Billboard>
      )}
      {tome > 0.001 && (
        <>
          <mesh material={mats.tomeBurst} position={[pack.x, pack.y + 1.6, centre.z - 1.6]} scale={[15 * tome, 13 * tome, 1]} renderOrder={3}>
            <planeGeometry />
          </mesh>
          <Billboard position={[pack.x, (pack.y + centre.y) * 0.5 - 0.6, centre.z - 0.9]}>
            <mesh material={mats.beam} scale={[4.6 * tome, 9 * tome, 1]} renderOrder={6}>
              <planeGeometry />
            </mesh>
          </Billboard>
          <Billboard position={[pack.x, pack.y + 0.9, pack.z - 0.8]}>
            <mesh material={mats.flare} scale={[2.6 * tome, 1.6 * tome, 1]} renderOrder={6}>
              <planeGeometry />
            </mesh>
          </Billboard>
          <Billboard position={[pack.x, STAGE_FLOOR_Y, pack.z]}>
            <mesh material={mats.pool} scale={[7 * tome, 1.4 * tome, 1]} renderOrder={4}>
              <planeGeometry />
            </mesh>
          </Billboard>
          {SHARDS.map((s, i) => (
            <mesh key={i} ref={(m) => void (shards.current[i] = m)} material={s.page ? mats.page : mats.shard} renderOrder={9}>
              <planeGeometry />
            </mesh>
          ))}
        </>
      )}
      {ribbons > 0.001 && (
        <group position={[pack.x, pack.y, pack.z]}>
          {geos.ribbons.map((g, i) => (
            <mesh key={i} geometry={g} material={mats.ribbons[i]} renderOrder={8} />
          ))}
        </group>
      )}
      {sides.map((p, i) => {
        const s = swirls[i] ?? 0;
        if (s <= 0.001) return null;
        return (
          <group key={i} position={[p.x, p.y - 0.3, p.z - 0.6]} rotation={[1.3, i ? -0.3 : 0.3, 0]} scale={0.6 + 0.4 * s}>
            <group ref={(g) => void (spin.current[i] = g)}>
              <mesh geometry={geos.swirls[i % 2]} material={mats.swirl} renderOrder={1} />
            </group>
          </group>
        );
      })}
    </group>
  );
}
