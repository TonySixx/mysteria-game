import { BufferGeometry, Color, DataTexture, DoubleSide, Group, Matrix3, Mesh, Quaternion, ShaderMaterial, Matrix4, Vector3, type Object3D, type Texture } from 'three';
import { TOKEN } from '../../../scene/layout/dimensions';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/shatter.vert.glsl?raw';
import frag from '../shaders/shatter.frag.glsl?raw';
import { bakeShatterTemplate, proceduralShatterGeometry } from './fracture';

/** Seconds a shattered token's chunks stay (fly, land, shrink away). */
export const SHATTER_LIFE = 1.6;

/** Art for a dying unit: `texture` may arrive later (loading); `release` when done. */
export interface ArtHandle {
  readonly texture: Texture | null;
  release(): void;
}

/** Resolves a card art key (`CardFace.image`) — the scene passes the card-art cache. */
export type ArtProvider = (key: string) => ArtHandle | null;

interface Slot {
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  active: boolean;
  t: number;
  rate: number;
  art: ArtHandle | null;
}

const blank = new DataTexture(new Uint8Array([200, 190, 220, 255]), 1, 1);
blank.needsUpdate = true;

/**
 * Token death shatter: the pre-fractured token (`pieces.token.shatter` template baked by
 * `bakeShatterTemplate`, or a procedural Voronoi fallback) bursts into chunks that keep the
 * unit's art on their faces, tumble, land on the table and shrink away. One draw per burst,
 * all motion in the vertex shader.
 */
export class ShatterSystem {
  readonly group = new Group();
  private readonly slots: Slot[] = [];
  private geometry: BufferGeometry;
  private readonly fallback: BufferGeometry;
  private template: Object3D | null = null;
  private seed = 1;
  private readonly basis = new Matrix3();
  private readonly m4 = new Matrix4();

  constructor(capacity = 6, disc?: { radius: number; height: number; cells: number; seed: number; glow: string }) {
    this.group.name = 'vfx.shatter';
    this.fallback = disc
      ? proceduralShatterGeometry(disc.radius, disc.height, disc.cells, disc.seed)
      : proceduralShatterGeometry(TOKEN.diameter / 2, TOKEN.height, 14);
    this.geometry = this.fallback;
    for (let i = 0; i < capacity; i += 1) {
      const material = new ShaderMaterial({
        vertexShader: glslVert(vert),
        fragmentShader: glsl(frag),
        uniforms: {
          uT: { value: 0 },
          uLife: { value: SHATTER_LIFE },
          uSeed: { value: 0 },
          uOrigin: { value: new Vector3() },
          uBasis: { value: new Matrix3() },
          uFloor: { value: 0.05 },
          uArt: { value: blank },
          uHasArt: { value: 0 },
          uFallback: { value: new Color('#B9B2D6').convertSRGBToLinear() },
          uGlowColor: { value: disc ? new Color(disc.glow) : new Color('#B678FF').convertSRGBToLinear() },
        },
        side: DoubleSide,
      });
      const mesh = new Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 30;
      this.group.add(mesh);
      this.slots.push({ mesh, active: false, t: 0, rate: 1, art: null });
    }
  }

  /** The loaded `pieces.token.shatter` scene, or null for the procedural fallback. */
  setTemplate(root: Object3D | null): void {
    if (root === this.template) return;
    this.template = root;
    const baked = root ? bakeShatterTemplate(root) : null;
    if (this.geometry !== this.fallback) this.geometry.dispose();
    this.geometry = baked ?? this.fallback;
    for (const slot of this.slots) slot.mesh.geometry = this.geometry;
  }

  /**
   * Bursts a token standing at `at` (its base). `orientation` is the token's world rotation
   * (tilt toward the camera); `art` the unit's art handle (released when the burst ends).
   */
  burst(at: Vector3, art: ArtHandle | null, rate = 1, orientation?: Quaternion | null): void {
    let slot = this.slots.find((s) => !s.active);
    if (!slot) {
      slot = this.slots.reduce((a, b) => (a.t > b.t ? a : b));
      slot.art?.release();
    }
    slot.active = true;
    slot.t = 0;
    slot.rate = rate;
    slot.art = art;
    const u = slot.mesh.material.uniforms;
    (u.uOrigin.value as Vector3).copy(at);
    this.seed = (this.seed * 48271) % 2147483647;
    u.uSeed.value = (this.seed % 1000) / 37;
    if (orientation) this.basis.setFromMatrix4(this.m4.makeRotationFromQuaternion(orientation));
    else this.basis.identity();
    (u.uBasis.value as Matrix3).copy(this.basis);
    u.uT.value = 0;
    slot.mesh.visible = true;
  }

  update(dt: number): void {
    for (const slot of this.slots) {
      if (!slot.active) continue;
      slot.t += dt * slot.rate;
      const u = slot.mesh.material.uniforms;
      u.uT.value = slot.t;
      const tex = slot.art?.texture ?? null;
      u.uArt.value = tex ?? blank;
      u.uHasArt.value = tex ? 1 : 0;
      if (slot.t >= SHATTER_LIFE) {
        slot.active = false;
        slot.mesh.visible = false;
        slot.art?.release();
        slot.art = null;
      }
    }
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
      slot.mesh.visible = false;
      slot.art?.release();
      slot.art = null;
    }
  }

  dispose(): void {
    this.clear();
    if (this.geometry !== this.fallback) this.geometry.dispose();
    this.fallback.dispose();
    for (const slot of this.slots) slot.mesh.material.dispose();
  }
}
