import {
  BufferAttribute,
  CustomBlending,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  StaticDrawUsage,
  DynamicDrawUsage,
} from 'three';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/particles.vert.glsl?raw';
import frag from '../shaders/particles.frag.glsl?raw';
import type { VfxTextures } from '../textures/vfxTextures';
import { ATLAS_GRID } from '../textures/vfxTextures';

/** Floats per particle (9 × vec4, see particles.vert.glsl). */
export const PARTICLE_STRIDE = 36;

/**
 * Everything one particle needs at spawn. Reuse one object (fill, `spawn`, repeat) — the
 * system copies the values, so emitting allocates nothing.
 */
export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  /** Start colour (linear RGB, already × intensity). */
  r0: number;
  g0: number;
  b0: number;
  r1: number;
  g1: number;
  b1: number;
  fade: number;
  hot: number;
  size0: number;
  size1: number;
  rotation: number;
  spin: number;
  gravity: number;
  drag: number;
  turbulence: number;
  turbulenceFreq: number;
  ax: number;
  ay: number;
  az: number;
  attract: number;
  orbit: number;
  cell: number;
  flipbook: number;
  rampRow: number;
  stretch: number;
  orient: number;
  additive: number;
  seed: number;
}

export function createParticleSpawn(): ParticleSpawn {
  return {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 1,
    r0: 1,
    g0: 1,
    b0: 1,
    r1: 1,
    g1: 1,
    b1: 1,
    fade: 1.5,
    hot: 0,
    size0: 0.2,
    size1: 0.1,
    rotation: 0,
    spin: 0,
    gravity: 0,
    drag: 0,
    turbulence: 0,
    turbulenceFreq: 4,
    ax: 0,
    ay: 0,
    az: 0,
    attract: 0,
    orbit: 0,
    cell: 0,
    flipbook: 0,
    rampRow: -1,
    stretch: 0,
    orient: 0,
    additive: 1,
    seed: 0,
  };
}

/**
 * One instanced mesh for every particle on screen (additive and alpha-blended together via
 * premultiplied blending, so one draw call). A ring buffer: when the tier budget is full the
 * oldest particle is overwritten — those are the fading tails, never the fresh impact.
 */
export class ParticleSystem {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private data: Float32Array;
  private buffer: InstancedInterleavedBuffer;
  private capacity: number;
  private head = 0;
  private spawnedThisFrame = 0;
  private frameStart = 0;
  private lastDeath = 0;
  private time = 0;
  private readonly rangeA = { start: 0, count: 0 };
  private readonly rangeB = { start: 0, count: 0 };

  constructor(capacity: number, textures: VfxTextures) {
    this.capacity = Math.max(64, Math.floor(capacity));
    this.data = new Float32Array(this.capacity * PARTICLE_STRIDE);
    this.buffer = new InstancedInterleavedBuffer(this.data, PARTICLE_STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    const corners = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
    geometry.setAttribute('position', new BufferAttribute(corners, 3).setUsage(StaticDrawUsage));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.bindAttributes(geometry);
    geometry.instanceCount = this.capacity;
    const material = new ShaderMaterial({
      vertexShader: glslVert(vert),
      fragmentShader: glsl(frag),
      uniforms: {
        uTime: { value: 0 },
        uAtlasGrid: { value: [ATLAS_GRID[0], ATLAS_GRID[1]] },
        uCameraBias: { value: 0.45 },
        uAtlas: { value: textures.sprites },
        uRamps: { value: textures.ramps },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    // Above flashes (52): sparks fly in front of the comic starburst.
    this.mesh.renderOrder = 53;
    this.mesh.visible = false;
    this.mesh.name = 'vfx.particles';
  }

  private bindAttributes(geometry: InstancedBufferGeometry): void {
    for (let i = 0; i < 9; i += 1) {
      geometry.setAttribute(`a${i}`, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
    }
  }

  get size(): number {
    return this.capacity;
  }

  /** Live particle budget changed (tier switch): reallocates and drops what is in flight. */
  setCapacity(capacity: number): void {
    const next = Math.max(64, Math.floor(capacity));
    if (next === this.capacity) return;
    this.capacity = next;
    // Frees the old GL buffer (three only deletes buffers on geometry dispose); the geometry
    // itself is re-uploaded with the new attributes on the next render.
    this.mesh.geometry.dispose();
    this.data = new Float32Array(next * PARTICLE_STRIDE);
    this.buffer = new InstancedInterleavedBuffer(this.data, PARTICLE_STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = this.mesh.geometry;
    for (let i = 0; i < 9; i += 1) geometry.deleteAttribute(`a${i}`);
    this.bindAttributes(geometry);
    geometry.instanceCount = next;
    this.head = 0;
    this.spawnedThisFrame = 0;
    this.lastDeath = 0;
    this.mesh.visible = false;
  }

  /**
   * Particles that may still be spawned this frame: a frame never writes more than the ring
   * holds (more would only overwrite its own particles) — a safety limit for bad content.
   */
  get frameRoom(): number {
    return Math.max(0, this.capacity - this.spawnedThisFrame);
  }

  /** Current particle clock (seconds); spawns are stamped with it. */
  get now(): number {
    return this.time;
  }

  spawn(p: ParticleSpawn, delay = 0): void {
    if (this.spawnedThisFrame === 0) this.frameStart = this.head;
    const o = this.head * PARTICLE_STRIDE;
    const d = this.data;
    const birth = this.time + delay;
    d[o] = p.x;
    d[o + 1] = p.y;
    d[o + 2] = p.z;
    d[o + 3] = birth;
    d[o + 4] = p.vx;
    d[o + 5] = p.vy;
    d[o + 6] = p.vz;
    d[o + 7] = p.life;
    d[o + 8] = p.r0;
    d[o + 9] = p.g0;
    d[o + 10] = p.b0;
    d[o + 11] = p.fade;
    d[o + 12] = p.r1;
    d[o + 13] = p.g1;
    d[o + 14] = p.b1;
    d[o + 15] = p.hot;
    d[o + 16] = p.size0;
    d[o + 17] = p.size1;
    d[o + 18] = p.rotation;
    d[o + 19] = p.spin;
    d[o + 20] = p.gravity;
    d[o + 21] = p.drag;
    d[o + 22] = p.turbulence;
    d[o + 23] = p.turbulenceFreq;
    d[o + 24] = p.ax;
    d[o + 25] = p.ay;
    d[o + 26] = p.az;
    d[o + 27] = p.attract;
    d[o + 28] = p.orbit;
    d[o + 29] = p.cell;
    d[o + 30] = p.flipbook;
    d[o + 31] = p.rampRow;
    d[o + 32] = p.stretch;
    d[o + 33] = p.orient;
    d[o + 34] = p.additive;
    d[o + 35] = p.seed;
    this.head = (this.head + 1) % this.capacity;
    this.spawnedThisFrame += 1;
    const death = birth + p.life;
    if (death > this.lastDeath) this.lastDeath = death;
  }

  /** Advances the particle clock and uploads this frame's spawns (one or two ranges). */
  update(time: number): void {
    this.time = time;
    this.mesh.material.uniforms.uTime.value = time;
    if (this.spawnedThisFrame > 0) {
      const ranges = this.buffer.updateRanges;
      ranges.length = 0;
      const count = Math.min(this.spawnedThisFrame, this.capacity);
      if (count >= this.capacity) {
        this.rangeA.start = 0;
        this.rangeA.count = this.capacity * PARTICLE_STRIDE;
        ranges.push(this.rangeA);
      } else {
        const first = Math.min(count, this.capacity - this.frameStart);
        this.rangeA.start = this.frameStart * PARTICLE_STRIDE;
        this.rangeA.count = first * PARTICLE_STRIDE;
        ranges.push(this.rangeA);
        if (first < count) {
          this.rangeB.start = 0;
          this.rangeB.count = (count - first) * PARTICLE_STRIDE;
          ranges.push(this.rangeB);
        }
      }
      this.buffer.needsUpdate = true;
      this.spawnedThisFrame = 0;
    }
    this.mesh.visible = time < this.lastDeath;
  }

  /** Kills every particle (resync, scene change). */
  clear(): void {
    for (let i = 0; i < this.capacity; i += 1) this.data[i * PARTICLE_STRIDE + 7] = 0;
    this.buffer.updateRanges.length = 0;
    this.buffer.needsUpdate = true;
    this.lastDeath = 0;
    this.spawnedThisFrame = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
