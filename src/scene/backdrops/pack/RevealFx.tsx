import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, DoubleSide, ShaderMaterial, type Group, type Vector3 } from 'three';
import type { Rarity } from '../../../domain/types';
import type { BackdropUniforms } from '../shared/backdropMaterials';
import { setRotation, setUniform } from '../shared/backdropRuntime';
import { arcRibbonGeometry, glowMaterial, streakMaterial } from '../shared/glow';
import { BURST_LOOK, PACK_COLORS } from './packSpec';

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
        float rays = pow(abs(sin(a * 9.0 + t * 0.08)), 12.0) + 0.6 * pow(abs(sin(a * 14.0 - t * 0.05 + 1.3)), 16.0);
        rays *= 0.55 + 0.45 * smoothstep(-0.6, 0.6, p.y);   // stronger upward, like the reference
        float fall = pow(max(1.0 - r, 0.0), 1.8);
        float core = pow(max(1.0 - r * 2.4, 0.0), 2.0);
        vec3 col = uColor * (uRays * rays * fall * 0.55 + core * 0.7 + fall * 0.1) * uStrength;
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

/** Rune ribbon streaming out of the tome: teal band with light rune marks, fading ends. */
function ribbonArcMaterial(uniforms: BackdropUniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uMotion: uniforms.uMotion, uColor: { value: new Color('#27C9C4') }, uMark: { value: new Color('#D8FFF8') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uMotion; uniform vec3 uColor; uniform vec3 uMark;
      varying vec2 vUv;
      void main() {
        float u = vUv.x * 14.0 - uTime * uMotion * 0.6;
        vec2 c = vec2(abs(fract(u) - 0.5) * 2.0, abs(vUv.y - 0.5) * 2.0);
        float mark = 1.0 - smoothstep(0.42, 0.55, c.x * 0.8 + c.y * 0.9);
        float edge = smoothstep(1.0, 0.75, c.y);
        vec3 col = mix(uColor * (0.75 + 0.35 * edge), uMark, mark * 0.85);
        float a = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}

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
 * Light of the reveal (pack-opening.png): a sunburst behind the centre card, teal light pouring
 * out of the opened tome, teal swirls around the side cards. Every part is driven on its own
 * (0..1) so the choreography can escalate per card. Additive, tone-mapped.
 */
export function RevealFx({ uniforms, motion, pack, centre, sides, burst, burstRarity = 'legendary', burstColor, tome, ribbons = 0, swirls = [] }: RevealFxProps) {
  const look = BURST_LOOK[burstRarity];
  const color = burstColor ?? look.color;
  const mats = useMemo(
    () => ({
      burst: burstMaterial(uniforms),
      halo: glowMaterial(color, 0.5, uniforms, 0.12, 3),
      beam: glowMaterial(PACK_COLORS.packLight, 0.8, uniforms, 0.2, 2),
      pool: glowMaterial(PACK_COLORS.packLight, 0.45, uniforms, 0.2, 2.5),
      swirl: streakMaterial('#6FF3FF', 1.5, uniforms, 0.22, 1),
      ribbon: ribbonArcMaterial(uniforms),
    }),
    [uniforms, color],
  );
  const arcs = useMemo(
    () => [arcRibbonGeometry(2.3, 0.1, 0, Math.PI * 1.3, 64), arcRibbonGeometry(2.3, 0.1, Math.PI, Math.PI * 1.3, 64), arcRibbonGeometry(1.15, 0.2, 0.1, Math.PI * 0.9, 40)],
    [],
  );
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      arcs.forEach((g) => g.dispose());
    },
    [mats, arcs],
  );
  const burstMat = mats.burst;
  useEffect(() => {
    setUniform(burstMat.uniforms.uColor, new Color(color));
    setUniform(burstMat.uniforms.uRays, look.rays);
    setUniform(burstMat.uniforms.uStrength, burst);
  }, [burstMat, color, look.rays, burst]);
  const spin = useRef<(Group | null)[]>([]);
  useFrame(() => {
    const t = uniforms.uTime.value * motion;
    spin.current.forEach((g, i) => {
      if (g) setRotation(g, 0, 0, t * (i % 2 ? -0.5 : 0.6) + i);
    });
  });
  const halo = burst * look.halo;
  return (
    <group>
      {burst > 0.001 && (
        <mesh material={mats.burst} position={[centre.x, centre.y + 0.4, centre.z - 1.4]} scale={[17, 14, 1]} renderOrder={2}>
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
          <Billboard position={[pack.x, (pack.y + centre.y) * 0.5 - 0.6, centre.z - 0.9]}>
            <mesh material={mats.beam} scale={[4.6 * tome, 9 * tome, 1]} renderOrder={6}>
              <planeGeometry />
            </mesh>
          </Billboard>
          <mesh material={mats.pool} position={[pack.x, 0.03, pack.z]} rotation={[-Math.PI / 2, 0, 0]} scale={[6 * tome, 5 * tome, 1]} renderOrder={4}>
            <planeGeometry />
          </mesh>
        </>
      )}
      {ribbons > 0.001 &&
        [-1, 1].map((side) => (
          <group
            key={side}
            position={[pack.x + side * (0.7 + 0.6 * ribbons), pack.y + 0.3, pack.z + 0.2]}
            scale={[side * (0.3 + 0.7 * ribbons), 0.3 + 0.7 * ribbons, 1]}
            rotation={[0.45, side * 0.55, side * -0.1]}
          >
            <mesh geometry={arcs[2]} material={mats.ribbon} renderOrder={8} />
          </group>
        ))}
      {sides.map((p, i) => {
        const s = swirls[i] ?? 0;
        if (s <= 0.001) return null;
        return (
          <group key={i} position={[p.x, p.y - 0.3, p.z + 0.4]} rotation={[1.3, i ? -0.3 : 0.3, 0]} scale={0.6 + 0.4 * s}>
            <group ref={(g) => void (spin.current[i] = g)}>
              <mesh geometry={arcs[i % 2]} material={mats.swirl} renderOrder={7} />
            </group>
          </group>
        );
      })}
    </group>
  );
}
