import {
  CustomBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  ZeroFactor,
  type Color,
  type Vector3,
} from 'three';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/glowCard.vert.glsl?raw';
import frag from '../shaders/glowCard.frag.glsl?raw';

/**
 * Glow cards (review M5, ARCHITECTURE L3): soft additive light halos that stand in for bloom on
 * the low tier. One instanced draw call for all of them, a ring buffer of `capacity` cards; each
 * card fades by itself in the shader, so spawning is the only CPU work (no per-frame writes).
 *
 * The runtime adds one behind every impact flash and shatter while bloom is off
 * (`VfxRuntime.setBloom(false)`); other code can use the class directly:
 *
 * ```ts
 * const glow = new GlowCards(32);
 * scene.add(glow.mesh);
 * glow.spawn(point, 1.2, color, 0.4); // each frame: glow.update(dt)
 * ```
 *
 * Brightness: colour × intensity ≤ 1.5 (large additive areas, materials README §4).
 */
export class GlowCards {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly center: InstancedBufferAttribute;
  private readonly color: InstancedBufferAttribute;
  private readonly life: InstancedBufferAttribute;
  private head = 0;
  private time = 0;
  private dirty = false;

  constructor(readonly capacity = 32) {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    this.center = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.color = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.life = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    // Born dead (far in the past).
    for (let i = 0; i < capacity; i += 1) {
      this.color.setW(i, -1000);
      this.life.setX(i, 0.001);
    }
    geometry.setAttribute('iCenter', this.center);
    geometry.setAttribute('iColor', this.color);
    geometry.setAttribute('iLife', this.life);
    geometry.instanceCount = capacity;
    const material = new ShaderMaterial({
      vertexShader: glslVert(vert),
      fragmentShader: glsl(frag),
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      // Pure light: colour adds, the destination alpha (card-art marker of the grade) is kept.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor,
      toneMapped: true,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'vfx.glowCards';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 47;
    this.mesh.visible = false;
  }

  /** A halo of `radius` world units at `at`, `color` × `intensity` (linear), fading over `life` s. */
  spawn(at: Vector3, radius: number, color: Color, life: number, intensity = 1): void {
    const i = this.head;
    this.head = (this.head + 1) % this.capacity;
    this.center.setXYZW(i, at.x, at.y, at.z, radius);
    this.color.setXYZW(i, color.r * intensity, color.g * intensity, color.b * intensity, this.time);
    this.life.setX(i, Math.max(0.05, life));
    this.dirty = true;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.mesh.material.uniforms.uTime.value = this.time;
    if (this.dirty) {
      this.center.needsUpdate = true;
      this.color.needsUpdate = true;
      this.life.needsUpdate = true;
      this.dirty = false;
    }
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i += 1) this.color.setW(i, -1000);
    this.dirty = true;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
