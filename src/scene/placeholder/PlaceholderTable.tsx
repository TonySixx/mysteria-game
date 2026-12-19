import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  type Mesh,
  ExtrudeGeometry,
  PlaneGeometry,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  ShaderMaterial,
} from 'three';
import { BOARD, HERO } from '../layout/dimensions';
import { createToonMaterial } from '../materials/toon';

/**
 * Stand-in for the battlefield environment (WP-ASSET-BATTLEFIELD replaces it with the painted
 * board model): a floating moonstone slab with flagstones, a gold inlay border, the glowing
 * centre seam and the violet void underneath (references/C/battlefield.png). Everything is
 * generated on the client: one canvas texture, a few meshes, one shader for the void.
 */
const SLAB = {
  halfWidth: BOARD.halfWidth + 1.25,
  halfDepth: Math.max(BOARD.halfDepth, HERO.z + HERO.diameter / 2) + 0.95,
  chamfer: 1.9,
  thickness: 1.1,
};

type Pt = [number, number];

function octagon(halfW: number, halfD: number, chamfer: number): Pt[] {
  return [
    [-halfW + chamfer, -halfD],
    [halfW - chamfer, -halfD],
    [halfW, -halfD + chamfer],
    [halfW, halfD - chamfer],
    [halfW - chamfer, halfD],
    [-halfW + chamfer, halfD],
    [-halfW, halfD - chamfer],
    [-halfW, -halfD + chamfer],
  ];
}

/** Shape in XY with y = −z, so that rotateX(−π/2) lays it on the XZ plane. */
function shapeOf(points: Pt[]): Shape {
  const shape = new Shape();
  points.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  return shape;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Flagstones painted on a canvas: irregular courses of lavender-grey stones, dark grout, cracks. */
function flagstoneTexture(): CanvasTexture {
  const W = 2048;
  const H = Math.round((W * SLAB.halfDepth) / SLAB.halfWidth);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const g = canvas.getContext('2d');
  if (!g) return texture;
  const rnd = seeded(7);
  g.fillStyle = '#5E5A8A';
  g.fillRect(0, 0, W, H);
  const px = W / (SLAB.halfWidth * 2); // pixels per world unit
  for (let y = -rnd() * 40; y < H; ) {
    const rowH = px * (0.85 + rnd() * 0.75);
    for (let x = -rnd() * px; x < W; ) {
      const w = px * (0.9 + rnd() * 1.4);
      const inset = 2.5 + rnd() * 2;
      const l = 0.86 + rnd() * 0.12;
      const tint = rnd();
      g.fillStyle = `rgb(${Math.round(166 * l + 16 * tint)},${Math.round(165 * l + 6 * tint)},${Math.round(200 * l + 4 * tint)})`;
      const j = () => (rnd() - 0.5) * 10;
      g.beginPath();
      g.moveTo(x + inset + j(), y + inset + j());
      g.lineTo(x + w - inset + j(), y + inset + j());
      g.lineTo(x + w - inset + j(), y + rowH - inset + j());
      g.lineTo(x + inset + j(), y + rowH - inset + j());
      g.closePath();
      g.fill();
      // Lit top edge, shaded bottom edge (painted light from the upper front).
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.moveTo(x + inset + 2, y + inset + 2);
      g.lineTo(x + w - inset - 2, y + inset + 2);
      g.stroke();
      g.strokeStyle = 'rgba(30,20,70,0.28)';
      g.beginPath();
      g.moveTo(x + inset + 2, y + rowH - inset - 2);
      g.lineTo(x + w - inset - 2, y + rowH - inset - 2);
      g.stroke();
      for (let i = 0; i < 10; i += 1) {
        g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(40,30,90,0.07)';
        g.fillRect(x + rnd() * w, y + rnd() * rowH, 3 + rnd() * 18, 2 + rnd() * 10);
      }
      if (rnd() > 0.72) {
        g.strokeStyle = 'rgba(50,40,100,0.45)';
        g.lineWidth = 2;
        g.beginPath();
        let cx = x + inset + rnd() * (w - inset * 2);
        let cy = y + inset;
        g.moveTo(cx, cy);
        for (let k = 0; k < 4; k += 1) {
          cx += (rnd() - 0.5) * w * 0.35;
          cy += rowH * 0.25;
          g.lineTo(cx, cy);
        }
        g.stroke();
      }
      x += w;
    }
    y += rowH;
  }
  return texture;
}

/** Vertical soft stripe (alpha profile) for the seam glow. */
function stripeTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 64);
  }
  return new CanvasTexture(canvas);
}

/** Flat mitred ribbon along a closed polygon (gold inlay) on y = 0, facing +Y. */
function polylineRibbon(points: Pt[], width: number): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    const [px, pz] = points[(i - 1 + n) % n];
    const [cx, cz] = points[i];
    const [nx, nz] = points[(i + 1) % n];
    const l1 = Math.hypot(cx - px, cz - pz);
    const l2 = Math.hypot(nx - cx, nz - cz);
    const n1x = -(cz - pz) / l1;
    const n1z = (cx - px) / l1;
    const n2x = -(nz - cz) / l2;
    const n2z = (nx - cx) / l2;
    let mx = n1x + n2x;
    let mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    mx /= ml;
    mz /= ml;
    const miter = width / 2 / Math.max(0.3, mx * n1x + mz * n1z);
    pos.push(cx - mx * miter, 0, cz - mz * miter, cx + mx * miter, 0, cz + mz * miter);
    const a = i * 2;
    const b = ((i + 1) % n) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const normals = new Float32Array(pos.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setIndex(idx);
  return geo;
}

const PLAIN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VOID_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main() {
  vec2 p = vUv * 7.0;
  float t = uTime * 0.01;
  float n = fbm(p + vec2(t, -t * 0.6));
  float m = fbm(p * 1.7 - vec2(t * 0.8, t) + n);
  vec3 col = mix(vec3(0.06, 0.03, 0.17), vec3(0.42, 0.15, 0.72), smoothstep(0.42, 0.85, n) * 0.9);
  col = mix(col, vec3(0.14, 0.24, 0.66), smoothstep(0.55, 0.9, m) * 0.55);
  vec2 g = vUv * 260.0;
  float h = hash(floor(g));
  float star = step(0.985, h) * smoothstep(0.35, 0.0, length(fract(g) - 0.5)) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 40.0));
  col += vec3(0.85, 0.8, 1.0) * star;
  gl_FragColor = vec4(col, 1.0);
}
`;

const SEAM_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uTime;
varying vec2 vUv;
void main() {
  float a = texture2D(uMap, vec2(0.5, vUv.y)).r;
  a = a * a;
  float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  float flow = 0.7 + 0.3 * sin(vUv.x * 46.0 - uTime * 1.6);
  gl_FragColor = vec4(uColor * a * edge * flow, 1.0);
}
`;

export function PlaceholderTable() {
  const geometry = useMemo(() => {
    const top = new ShapeGeometry(shapeOf(octagon(SLAB.halfWidth, SLAB.halfDepth, SLAB.chamfer)));
    top.rotateX(-Math.PI / 2);
    const pos = top.getAttribute('position');
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
      uv[i * 2] = (pos.getX(i) + SLAB.halfWidth) / (SLAB.halfWidth * 2);
      uv[i * 2 + 1] = 1 - (pos.getZ(i) + SLAB.halfDepth) / (SLAB.halfDepth * 2);
    }
    top.setAttribute('uv', new BufferAttribute(uv, 2));
    const rim = new ExtrudeGeometry(shapeOf(octagon(SLAB.halfWidth, SLAB.halfDepth, SLAB.chamfer)), {
      depth: SLAB.thickness,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.16,
      bevelSegments: 1,
    });
    rim.rotateX(-Math.PI / 2);
    rim.translate(0, -SLAB.thickness - 0.16, 0);
    const inlayOuter = polylineRibbon(octagon(SLAB.halfWidth - 0.42, SLAB.halfDepth - 0.38, SLAB.chamfer - 0.18), 0.08);
    const inlayInner = polylineRibbon(octagon(SLAB.halfWidth - 0.6, SLAB.halfDepth - 0.56, SLAB.chamfer - 0.26), 0.035);
    const seam = new PlaneGeometry(SLAB.halfWidth * 2 - 1.3, 0.045);
    seam.rotateX(-Math.PI / 2);
    const seamGlow = new PlaneGeometry(SLAB.halfWidth * 2 - 0.9, 0.55);
    seamGlow.rotateX(-Math.PI / 2);
    const voidPlane = new PlaneGeometry(160, 160);
    voidPlane.rotateX(-Math.PI / 2);
    return { top, rim, inlayOuter, inlayInner, seam, seamGlow, voidPlane };
  }, []);

  const materials = useMemo(() => {
    const map = flagstoneTexture();
    const stripe = stripeTexture();
    return {
      map,
      stripe,
      stone: createToonMaterial({ color: '#FFFFFF', map }),
      rim: createToonMaterial({ color: '#3E3A66' }),
      gold: createToonMaterial({ color: '#E8BE5E', emissive: '#8A5A16', emissiveIntensity: 0.6 }),
      seam: createToonMaterial({ color: '#F6C8FF', emissive: '#D46BFF', emissiveIntensity: 1.4 }),
      seamGlow: new ShaderMaterial({
        uniforms: { uMap: { value: stripe }, uColor: { value: new Color('#B85CFF') }, uTime: { value: 0 } },
        vertexShader: PLAIN_VERTEX,
        fragmentShader: SEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
      void: new ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: PLAIN_VERTEX, fragmentShader: VOID_FRAGMENT, depthWrite: false, toneMapped: false }),
    };
  }, []);

  useEffect(
    () => () => {
      Object.values(geometry).forEach((g) => g.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    },
    [geometry, materials],
  );

  const voidMesh = useRef<Mesh<BufferGeometry, ShaderMaterial>>(null);
  const seamMesh = useRef<Mesh<BufferGeometry, ShaderMaterial>>(null);
  useFrame((state) => {
    for (const mesh of [voidMesh.current, seamMesh.current]) if (mesh) mesh.material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <group>
      <color attach="background" args={['#0F0A26']} />
      <mesh ref={voidMesh} geometry={geometry.voidPlane} material={materials.void} position-y={-9} renderOrder={-100} />
      <mesh geometry={geometry.rim} material={materials.rim} />
      <mesh geometry={geometry.top} material={materials.stone} position-y={-0.002} />
      <mesh geometry={geometry.inlayOuter} material={materials.gold} position-y={0.004} renderOrder={10} />
      <mesh geometry={geometry.inlayInner} material={materials.gold} position-y={0.004} renderOrder={10} />
      <mesh ref={seamMesh} geometry={geometry.seamGlow} material={materials.seamGlow} position-y={0.006} renderOrder={10} />
      <mesh geometry={geometry.seam} material={materials.seam} position-y={0.005} renderOrder={10} />
    </group>
  );
}
