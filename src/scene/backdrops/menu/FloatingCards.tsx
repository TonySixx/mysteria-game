import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  Color,
  ExtrudeGeometry,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Shape,
  ShaderMaterial,
  type Group,
} from 'three';
import { useCardArt } from '../../textures/useCardArt';
import { bakedMetalMaterial, hdr, type BackdropUniforms } from '../shared/backdropMaterials';
import { glowMaterial } from '../shared/glow';
import type { FloatingCardSpec } from './menuSceneSpec';

/** Card size (ARCHITECTURE §6.1 / dimensions.ts): 1.5 × 2.1, pivot centre, front +Z, top +Y. */
const W = 1.5;
const H = 2.1;
const ART = { w: 1.32, h: 1.5, y: 0.18 };
const DEG = Math.PI / 180;

function roundedRect(shape: Shape, x: number, y: number, w: number, h: number, r: number): Shape {
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/** Wing of the bottom emblem (right half; mirrored for the left). */
function wingShape(sign: number): Shape {
  const w = new Shape();
  w.moveTo(sign * 0.1, 0.05);
  w.quadraticCurveTo(sign * 0.32, 0.12, sign * 0.5, 0.05);
  w.lineTo(sign * 0.44, 0.0);
  w.quadraticCurveTo(sign * 0.3, 0.02, sign * 0.1, -0.06);
  w.lineTo(sign * 0.1, 0.05);
  return w;
}

/** Shared geometry of the placeholder card (gilded border, art window, winged emblem, gem). */
function useCardGeometry() {
  return useMemo(() => {
    const extrude = (shape: Shape | Shape[], depth: number, bevel: number) =>
      new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
    const outer = roundedRect(new Shape(), -W / 2, -H / 2, W, H, 0.1);
    outer.holes.push(roundedRect(new Shape(), -W / 2 + 0.055, -H / 2 + 0.055, W - 0.11, H - 0.11, 0.06));
    const frame = extrude(outer, 0.04, 0.016);
    frame.translate(0, 0, -0.02);
    const border = roundedRect(new Shape(), -ART.w / 2 - 0.035, ART.y - ART.h / 2 - 0.035, ART.w + 0.07, ART.h + 0.07, 0.03);
    border.holes.push(roundedRect(new Shape(), -ART.w / 2, ART.y - ART.h / 2, ART.w, ART.h, 0.02));
    const artFrame = extrude(border, 0.02, 0.008);
    const body = extrude(roundedRect(new Shape(), -W / 2 + 0.02, -H / 2 + 0.02, W - 0.04, H - 0.04, 0.09), 0.03, 0);
    body.translate(0, 0, -0.03);
    const art = new PlaneGeometry(ART.w, ART.h);
    // square art cropped to the window aspect (UVs, so the shared cached texture stays untouched)
    const uv = art.attributes.uv;
    const crop = (1 - ART.w / ART.h) / 2;
    for (let i = 0; i < uv.count; i++) uv.setX(i, crop + uv.getX(i) * (1 - 2 * crop));
    art.translate(0, ART.y, 0.006);
    const disc = new Shape();
    disc.absarc(0, 0, 0.15, 0, Math.PI * 2, false);
    const discHole = new Shape();
    discHole.absarc(0, 0, 0.085, 0, Math.PI * 2, true);
    disc.holes.push(discHole);
    const emblem = extrude([disc, wingShape(1), wingShape(-1)], 0.03, 0.012);
    emblem.translate(0, -0.79, 0.0);
    const gem = new OctahedronGeometry(0.085, 0);
    gem.scale(1, 1.3, 0.6);
    const glow = new PlaneGeometry(W * 1.6, H * 1.45);
    glow.translate(0, 0, -0.08);
    return { frame, artFrame, body, art, emblem, gem, glow };
  }, []);
}

function CardBackFace({ material }: { material: ShaderMaterial }) {
  return (
    <mesh material={material} position={[0, 0, 0.004]}>
      <planeGeometry args={[W - 0.12, H - 0.12]} />
    </mesh>
  );
}

/** Placeholder card back (until WP-ASSET-CARDBACKS ships the 3D backs): stone panel with a gold sigil. */
function cardBackMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uGold: { value: new Color('#E6A23C') }, uStone: { value: new Color('#6E6A82') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uGold; uniform vec3 uStone;
      varying vec2 vUv;
      float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
      void main() {
        vec2 p = (vUv - 0.5) * vec2(1.38, 1.98);
        float n = fract(sin(dot(floor(vUv * 64.0), vec2(12.9898, 78.233))) * 43758.5453);
        vec3 col = uStone * (0.82 + 0.12 * n) * (1.0 - 0.35 * length(p));
        float diamond = abs(p.x) + abs(p.y) * 0.72;
        float ring = abs(length(p) - 0.34);
        float g = 0.0;
        g = max(g, 1.0 - smoothstep(0.015, 0.03, abs(box(p, vec2(0.6, 0.9)))));
        g = max(g, 1.0 - smoothstep(0.02, 0.04, abs(diamond - 0.55)));
        g = max(g, 1.0 - smoothstep(0.02, 0.035, ring));
        g = max(g, 1.0 - smoothstep(0.08, 0.1, length(p)));
        col = mix(col, uGold * (0.9 + 0.3 * (p.y + 0.5)), g);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    toneMapped: false,
  });
}

interface CardProps {
  spec: FloatingCardSpec;
  uniforms: BackdropUniforms;
  geometry: ReturnType<typeof useCardGeometry>;
  materials: { frame: MeshBasicMaterial; body: MeshBasicMaterial; gem: MeshBasicMaterial; glow: ShaderMaterial; back: ShaderMaterial };
  motion: number;
}

function FloatingCard({ spec, uniforms, geometry, materials, motion }: CardProps) {
  const group = useRef<Group>(null);
  const art = useCardArt(spec.art, 512);
  const artMaterial = useMemo(() => new MeshBasicMaterial({ toneMapped: false, color: '#ffffff' }), []);
  useEffect(() => {
    artMaterial.map = art;
    artMaterial.color.set(art ? '#ffffff' : '#2a1d4a');
    artMaterial.needsUpdate = true;
  }, [art, artMaterial]);
  useEffect(() => () => artMaterial.dispose(), [artMaterial]);

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = uniforms.uTime.value * motion;
    const w = (2 * Math.PI) / spec.period;
    g.position.set(spec.position[0], spec.position[1] + Math.sin(t * w + spec.phase) * spec.bob, spec.position[2]);
    g.rotation.set(
      (spec.pitch + Math.sin(t * w * 0.7 + spec.phase) * 2) * DEG,
      (spec.yaw + Math.sin(t * w * 0.5 + spec.phase + 1) * 4) * DEG,
      (spec.roll + Math.sin(t * w * 0.6 + spec.phase + 2) * 1.5) * DEG,
      'YXZ',
    );
  });

  return (
    <group ref={group} position={spec.position as [number, number, number]} scale={spec.scale}>
      <mesh geometry={geometry.glow} material={materials.glow} renderOrder={5} />
      <mesh geometry={geometry.body} material={materials.body} />
      {spec.art ? <mesh geometry={geometry.art} material={artMaterial} /> : <CardBackFace material={materials.back} />}
      <mesh geometry={geometry.frame} material={materials.frame} />
      {spec.art && <mesh geometry={geometry.artFrame} material={materials.frame} />}
      {spec.art && <mesh geometry={geometry.emblem} material={materials.frame} />}
      <mesh geometry={geometry.gem} material={materials.gem} position={[0, H / 2 - 0.04, 0.05]} />
      {spec.art && <mesh geometry={geometry.gem} material={materials.gem} position={[0, -0.79, 0.04]} scale={0.8} />}
    </group>
  );
}

/**
 * Cards floating around the crystal (menu.png). Placeholder card built in code — a gilded
 * frame around the real card art — until the shared 3D card (`pieces.card`, WP-ASSET-PIECES)
 * is available with runtime slot materials; it shares the card convention (1.5 × 2.1, pivot
 * centre, front +Z, top +Y) so the swap is local to this file.
 */
export function FloatingCards({ cards, uniforms, motion }: { cards: readonly FloatingCardSpec[]; uniforms: BackdropUniforms; motion: number }) {
  const geometry = useCardGeometry();
  const materials = useMemo(
    () => ({
      frame: bakedMetalMaterial(uniforms, { color: '#D49434', shine: 0.9, lit: true }),
      body: new MeshBasicMaterial({ color: '#170f2c', toneMapped: false }),
      gem: new MeshBasicMaterial({ color: hdr('#57D4FF', 1.8) }),
      glow: glowMaterial('#5FD8FF', 0.22, uniforms, 0.25, 4),
      back: cardBackMaterial(),
    }),
    [uniforms],
  );
  useEffect(
    () => () => {
      Object.values(materials).forEach((m) => m.dispose());
      Object.values(geometry).forEach((g) => g.dispose());
    },
    [materials, geometry],
  );
  return (
    <group>
      {cards.map((spec, i) => (
        <FloatingCard key={i} spec={spec} uniforms={uniforms} geometry={geometry} materials={materials} motion={motion} />
      ))}
    </group>
  );
}
