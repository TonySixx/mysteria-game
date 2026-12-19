import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  NormalBlending,
  ShaderMaterial,
  Uint16BufferAttribute,
} from 'three';
import { glowTexture } from '../shared/textures';

/**
 * The floor decals of every token in two instanced draws (review M7): the owner-coloured rune
 * circle (with the ready/selected halo folded into its shader) and the blob shadow. Tokens
 * `alloc()` a slot and write their pose and parameters each frame; a free slot is scaled to 0.
 */
export const DECAL_CAPACITY = 32;
/** The ring quad is this much wider than the ring itself, room for the halo. */
const HALO_ROOM = 1.12;

const ringVertex = /* glsl */ `
  attribute vec3 aColor;
  attribute vec4 aParams; // intensity, ignite, seed, halo
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec4 vParams;
  varying float vSeed;
  void main() {
    vUv = uv;
    vColor = aColor;
    vParams = aParams;
    vSeed = aParams.z;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const ringFragment = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec4 vParams;
  varying float vSeed;

  float hash(float n) { return fract(sin(n * 91.345 + vSeed * 17.0) * 43758.5453); }
  float band(float r, float c, float w) { return smoothstep(w, 0.0, abs(r - c)); }

  void main() {
    float uIntensity = vParams.x;
    float uIgnite = max(vParams.y, 0.001);
    float haloAmount = vParams.w;
    vec2 p = (vUv * 2.0 - 1.0) * ${HALO_ROOM.toFixed(3)};
    float r0 = length(p);
    // Ready / selected halo: a soft owner-coloured glow around the circle.
    float haloGlow = haloAmount * smoothstep(${HALO_ROOM.toFixed(3)}, 0.97, r0) * smoothstep(0.8, 0.98, r0) * 0.22;
    float r = r0 / uIgnite;
    if (r > 1.0 && haloGlow <= 0.0) discard;
    float a = atan(p.y, p.x);
    float v = 0.0;
    vec3 col = vColor;
    if (r <= 1.0) {
      float spin = uTime * 0.12;
      // two crisp circles
      float rings = band(r, 0.965, 0.015) + band(r, 0.86, 0.012);
      // rune glyph band: 28 cells, each a short stroke pattern
      float cells = 28.0;
      float u = (a + spin) / 6.2831853 * cells;
      float cell = floor(u);
      float fu = fract(u);
      float h = hash(cell);
      float h2 = hash(cell + 31.0);
      float glyphR = smoothstep(0.865, 0.88, r) * smoothstep(0.95, 0.935, r);
      float stroke = step(0.18, fu) * step(fu, 0.82);
      float vert = smoothstep(0.09, 0.0, abs(fu - 0.5 - (h - 0.5) * 0.4));
      float hor = smoothstep(0.016, 0.0, abs(r - mix(0.885, 0.93, h2))) * stroke;
      float diag = smoothstep(0.08, 0.0, abs((fu - 0.5) - (r - 0.907) * 9.0 * (h > 0.5 ? 1.0 : -1.0))) * step(0.35, h2);
      float glyph = glyphR * max(max(vert * step(0.25, h), hor), diag) * 1.4;
      // small dots on the outer circle
      float dots = smoothstep(0.03, 0.0, length(vec2(fract(u * 0.5) - 0.5, (r - 0.985) * 9.0))) * 0.7;
      // faint inner glow and outer halo (the bloom pass widens whatever is left: keep them low)
      float fill = smoothstep(0.98, 0.35, r) * 0.05;
      float halo = smoothstep(1.0, 0.94, r) * smoothstep(0.86, 0.95, r) * 0.2;
      // Soft glow hugging each line (battlefield.png: the two lines read as glowing).
      float lineGlow = band(r, 0.965, 0.05) * 0.26 + band(r, 0.86, 0.04) * 0.2;
      float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + vSeed * 6.0);
      v = (rings * 1.15 + glyph + dots + halo + lineGlow) * pulse + fill;
      float fade = smoothstep(1.0, 0.97, r);
      col = mix(vColor, vec3(1.0), clamp(rings * 0.35 + glyph * 0.25, 0.0, 0.55));
      v *= fade;
    }
    // Two thin crisp glowing lines with legible runes (battlefield.png): the peak stays near 1.3 under bloom.
    gl_FragColor = vec4(col * min(v * uIntensity, 1.3) + vColor * haloGlow, 1.0);
  }
`;

const shadowVertex = /* glsl */ `
  attribute float aOpacity;
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    vUv = uv;
    vOpacity = aOpacity;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const shadowFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vOpacity;
  void main() {
    float a = texture2D(uMap, vUv).a * vOpacity;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
  }
`;

/** Unit quad lying flat on the table (XZ), UV 0…1. */
function floorQuad(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex(new Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1));
  return g;
}

const m = new Matrix4();
const ZERO = new Matrix4().makeScale(0, 0, 0);

export interface RingParams {
  color: Color;
  intensity: number;
  ignite: number;
  seed: number;
  halo: number;
}

export class TokenDecals {
  readonly root = new Group();
  private readonly rings: InstancedMesh;
  private readonly shadows: InstancedMesh;
  private readonly ringMaterial: ShaderMaterial;
  private readonly color = new InstancedBufferAttribute(new Float32Array(DECAL_CAPACITY * 3), 3);
  private readonly params = new InstancedBufferAttribute(new Float32Array(DECAL_CAPACITY * 4), 4);
  private readonly opacity = new InstancedBufferAttribute(new Float32Array(DECAL_CAPACITY), 1);
  private readonly free: number[] = [];

  constructor() {
    this.root.name = 'token-decals';
    const ringGeometry = floorQuad();
    ringGeometry.setAttribute('aColor', this.color);
    ringGeometry.setAttribute('aParams', this.params);
    this.ringMaterial = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    this.rings = this.instanced(ringGeometry, this.ringMaterial, 20, 'rune-rings');

    const shadowGeometry = floorQuad();
    shadowGeometry.setAttribute('aOpacity', this.opacity);
    const shadowMaterial = new ShaderMaterial({
      uniforms: { uMap: { value: glowTexture() }, uColor: { value: new Color('#05030F') } },
      vertexShader: shadowVertex,
      fragmentShader: shadowFragment,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      toneMapped: false,
    });
    this.shadows = this.instanced(shadowGeometry, shadowMaterial, 19, 'token-shadows');
    for (let i = DECAL_CAPACITY - 1; i >= 0; i -= 1) this.free.push(i);
  }

  /** A slot for one token's decals, or −1 when all are taken (the token then draws none). */
  alloc(): number {
    return this.free.pop() ?? -1;
  }

  release(slot: number): void {
    if (slot < 0) return;
    this.rings.setMatrixAt(slot, ZERO);
    this.shadows.setMatrixAt(slot, ZERO);
    this.rings.instanceMatrix.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.free.push(slot);
  }

  setTime(t: number): void {
    (this.ringMaterial.uniforms.uTime as { value: number }).value = t;
  }

  /** The rune circle (diameter `size`) centred at x, y, z. */
  ring(slot: number, x: number, y: number, z: number, size: number, p: RingParams): void {
    if (slot < 0) return;
    const s = size * HALO_ROOM;
    this.rings.setMatrixAt(slot, m.makeScale(s, 1, s).setPosition(x, y, z));
    this.rings.instanceMatrix.needsUpdate = true;
    this.color.setXYZ(slot, p.color.r, p.color.g, p.color.b);
    this.params.setXYZW(slot, p.intensity, p.ignite, p.seed, p.halo);
    this.color.needsUpdate = true;
    this.params.needsUpdate = true;
  }

  /** The blob shadow (diameter `size`) at x, y, z with `opacity`. */
  shadow(slot: number, x: number, y: number, z: number, size: number, opacity: number): void {
    if (slot < 0) return;
    this.shadows.setMatrixAt(slot, m.makeScale(size, 1, size).setPosition(x, y, z));
    this.shadows.instanceMatrix.needsUpdate = true;
    this.opacity.setX(slot, opacity);
    this.opacity.needsUpdate = true;
  }

  private instanced(geometry: BufferGeometry, material: ShaderMaterial, renderOrder: number, name: string): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, DECAL_CAPACITY);
    for (let i = 0; i < DECAL_CAPACITY; i += 1) mesh.setMatrixAt(i, ZERO);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.name = name;
    this.root.add(mesh);
    return mesh;
  }
}
