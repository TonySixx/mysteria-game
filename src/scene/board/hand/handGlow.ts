import {
  BufferGeometry,
  Color,
  CustomBlending,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Uint16BufferAttribute,
  type Object3D,
} from 'three';

/**
 * Playable glow and unplayable dim of every hand card in ONE instanced draw (battlefield.png:
 * the playable card wears a teal rim light). A plate just in front of the card face: inside the
 * card's rounded rect it darkens (dim), outside it glows (premultiplied: rgb adds, alpha darkens).
 */
export const GLOW_CAPACITY = 24;
/** Card body half size in model units (pieces.card.hand.*), corner radius. */
const HALF_W = 0.75;
const HALF_H = 1.05;
const CORNER = 0.1;
const MARGIN = 0.22;
/** In front of the gems (z 0.06), behind the next card's back (one LAYER away). */
const PLATE_Z = 0.066;

const vertexShader = /* glsl */ `
  attribute vec2 aAmount; // glow, dim
  varying vec2 vP;
  varying vec2 vAmount;
  void main() {
    vP = position.xy;
    vAmount = aAmount;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  varying vec2 vP;
  varying vec2 vAmount;
  float sdRound(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    float d = sdRound(vP, vec2(${HALF_W.toFixed(3)}, ${HALF_H.toFixed(3)}), ${CORNER.toFixed(3)});
    float glow = vAmount.x;
    float pulse = 0.88 + 0.12 * sin(uTime * 3.0);
    float outer = d > 0.0 ? exp(-d * 22.0) * (1.0 - smoothstep(${(MARGIN * 0.7).toFixed(3)}, ${MARGIN.toFixed(3)}, d)) : 0.0;
    float rim = smoothstep(0.035, 0.0, abs(d - 0.012));
    vec3 rgb = uColor * glow * pulse * (outer * 0.8 + rim * 0.75);
    float inside = smoothstep(0.012, -0.004, d);
    float a = vAmount.y * inside;
    if (a < 0.002 && max(rgb.r, max(rgb.g, rgb.b)) < 0.002) discard;
    gl_FragColor = vec4(rgb, a);
  }
`;

const ZERO = new Matrix4().makeScale(0, 0, 0);
const m = new Matrix4();
const offset = new Matrix4().makeTranslation(0, 0, PLATE_Z);

function plate(): BufferGeometry {
  const w = HALF_W + MARGIN;
  const h = HALF_H + MARGIN;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-w, -h, 0, w, -h, 0, w, h, 0, -w, h, 0], 3));
  g.setIndex(new Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1));
  return g;
}

export class HandGlow {
  readonly mesh: InstancedMesh;
  private readonly amount = new InstancedBufferAttribute(new Float32Array(GLOW_CAPACITY * 2), 2);
  private readonly material: ShaderMaterial;
  private readonly free: number[] = [];

  constructor(color = '#2EE6D6') {
    const geometry = plate();
    geometry.setAttribute('aAmount', this.amount);
    this.material = new ShaderMaterial({
      uniforms: { uColor: { value: new Color(color) }, uTime: { value: 0 } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.mesh = new InstancedMesh(geometry, this.material, GLOW_CAPACITY);
    for (let i = 0; i < GLOW_CAPACITY; i += 1) this.mesh.setMatrixAt(i, ZERO);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 82;
    this.mesh.name = 'hand-glow';
    for (let i = GLOW_CAPACITY - 1; i >= 0; i -= 1) this.free.push(i);
  }

  alloc(): number {
    return this.free.pop() ?? -1;
  }

  release(slot: number): void {
    if (slot < 0) return;
    this.mesh.setMatrixAt(slot, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.free.push(slot);
  }

  setTime(t: number): void {
    (this.material.uniforms.uTime as { value: number }).value = t;
  }

  setColor(hex: string): void {
    (this.material.uniforms.uColor as { value: Color }).value.set(hex);
  }

  /** `card`: the card model's group (model units, front face +Z); glow and dim 0…1. */
  write(slot: number, card: Object3D, glow: number, dim: number): void {
    if (slot < 0) return;
    if (glow < 0.004 && dim < 0.004) this.mesh.setMatrixAt(slot, ZERO);
    else this.mesh.setMatrixAt(slot, m.multiplyMatrices(card.matrixWorld, offset));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.amount.setXY(slot, glow, dim);
    this.amount.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
