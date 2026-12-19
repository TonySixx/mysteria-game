import {
  BufferGeometry,
  Color,
  CustomBlending,
  DataTexture,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  OneFactor,
  OneMinusSrcAlphaFactor,
  RGBAFormat,
  ShaderMaterial,
  Uint16BufferAttribute,
  UnsignedByteType,
  type Object3D,
} from 'three';
import { SPELL_OUTLINE, UNIT_OUTLINE } from './cardOutline';

/**
 * Playable glow and unplayable dim of every hand card in ONE instanced draw (battlefield.png:
 * the playable card wears a teal rim light). A plate just in front of the card face: inside the
 * card's silhouette it darkens (dim), outside it glows (premultiplied: rgb adds, alpha darkens).
 * The silhouette is the painted frame's own outline (gems and point included), read from a small
 * distance field built once from the outline polygons (cardOutline.ts).
 */
export const GLOW_CAPACITY = 24;
/** How far the glow reaches past the silhouette (model units). */
const MARGIN = 0.22;
/** Distances stored in the field: -RANGE … +RANGE around the silhouette (model units). */
const RANGE = 0.3;
/** The plate: the outlines' bounding box plus the margin (model units; pieces.card.hand.*). */
const X0 = -0.815 - MARGIN;
const X1 = 0.811 + MARGIN;
const Y0 = -1.13 - MARGIN;
const Y1 = 1.052 + MARGIN;
const FIELD_W = 128;
const FIELD_H = 176;
/** In front of the gems (z 0.06), behind the next card's back (one LAYER away). */
const PLATE_Z = 0.066;

const vertexShader = /* glsl */ `
  attribute vec3 aAmount; // glow, dim, kind (0 unit, 1 spell / secret)
  varying vec2 vP;
  varying vec3 vAmount;
  void main() {
    vP = position.xy;
    vAmount = aAmount;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform sampler2D uField;
  varying vec2 vP;
  varying vec3 vAmount;
  void main() {
    vec2 uv = (vP - vec2(${X0.toFixed(4)}, ${Y0.toFixed(4)})) / vec2(${(X1 - X0).toFixed(4)}, ${(Y1 - Y0).toFixed(4)});
    vec4 field = texture2D(uField, uv);
    float d = (mix(field.r, field.g, step(0.5, vAmount.z)) - 0.5) * ${(2 * RANGE).toFixed(3)};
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
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([X0, Y0, 0, X1, Y0, 0, X1, Y1, 0, X0, Y1, 0], 3));
  g.setIndex(new Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1));
  return g;
}

/** Signed distance from a point to a closed polygon (flat x, y pairs): negative inside. */
export function signedDistance(px: number, py: number, polygon: readonly number[]): number {
  let best = Infinity;
  let inside = false;
  const n = polygon.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const ax = polygon[j * 2];
    const ay = polygon[j * 2 + 1];
    const bx = polygon[i * 2];
    const by = polygon[i * 2 + 1];
    const ex = bx - ax;
    const ey = by - ay;
    const len = ex * ex + ey * ey;
    const t = len > 0 ? Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / len)) : 0;
    const dx = px - (ax + ex * t);
    const dy = py - (ay + ey * t);
    best = Math.min(best, dx * dx + dy * dy);
    if (ay > py !== by > py && px < ax + ((py - ay) / (by - ay)) * ex) inside = !inside;
  }
  const d = Math.sqrt(best);
  return inside ? -d : d;
}

let field: DataTexture | null = null;
/** Distance field of both silhouettes over the plate: R = unit card, G = spell / secret card. Shared. */
function silhouetteField(): DataTexture {
  if (field) return field;
  const data = new Uint8Array(FIELD_W * FIELD_H * 4);
  const encode = (d: number) => Math.round(Math.min(1, Math.max(0, d / (2 * RANGE) + 0.5)) * 255);
  for (let y = 0; y < FIELD_H; y += 1) {
    const py = Y0 + ((y + 0.5) / FIELD_H) * (Y1 - Y0);
    for (let x = 0; x < FIELD_W; x += 1) {
      const px = X0 + ((x + 0.5) / FIELD_W) * (X1 - X0);
      const o = (y * FIELD_W + x) * 4;
      data[o] = encode(signedDistance(px, py, UNIT_OUTLINE));
      data[o + 1] = encode(signedDistance(px, py, SPELL_OUTLINE));
      data[o + 3] = 255;
    }
  }
  field = new DataTexture(data, FIELD_W, FIELD_H, RGBAFormat, UnsignedByteType);
  field.minFilter = LinearFilter;
  field.magFilter = LinearFilter;
  field.generateMipmaps = false;
  field.needsUpdate = true;
  return field;
}

export class HandGlow {
  readonly mesh: InstancedMesh;
  private readonly amount = new InstancedBufferAttribute(new Float32Array(GLOW_CAPACITY * 3), 3);
  private readonly material: ShaderMaterial;
  private readonly free: number[] = [];

  constructor(color = '#2EE6D6') {
    const geometry = plate();
    geometry.setAttribute('aAmount', this.amount);
    this.material = new ShaderMaterial({
      uniforms: { uColor: { value: new Color(color) }, uTime: { value: 0 }, uField: { value: silhouetteField() } },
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

  /**
   * `card`: the card model's group (model units, front face +Z); glow and dim 0…1; `plain`: a
   * spell or secret face (no stat sockets at the bottom corners).
   */
  write(slot: number, card: Object3D, glow: number, dim: number, plain = false): void {
    if (slot < 0) return;
    if (glow < 0.004 && dim < 0.004) this.mesh.setMatrixAt(slot, ZERO);
    else this.mesh.setMatrixAt(slot, m.multiplyMatrices(card.matrixWorld, offset));
    this.mesh.instanceMatrix.needsUpdate = true;
    this.amount.setXYZ(slot, glow, dim, plain ? 1 : 0);
    this.amount.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}
