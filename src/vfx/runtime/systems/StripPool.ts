import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
} from 'three';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/strip.vert.glsl?raw';
import frag from '../shaders/strip.frag.glsl?raw';
import type { VfxTextures } from '../textures/vfxTextures';
import { ATLAS_GRID } from '../textures/vfxTextures';

export const STRIP_MODE = { ribbon: 0, lightning: 1, holy: 2, arcane: 3, shadow: 4 } as const;
export type StripMode = keyof typeof STRIP_MODE;

/** Max points per strip (head … tail). */
export const STRIP_POINTS = 48;

export interface StripUniforms {
  uMode: { value: number };
  uColor: { value: Color };
  uRampRow: { value: number };
  uAge: { value: number };
  uOpacity: { value: number };
  uRunes: { value: number };
  uRuneSpacing: { value: number };
  uWidth: { value: number };
  uSeed: { value: number };
}

/**
 * A pooled camera-facing strip. Write points head-first with `point()`, then `commit(n)`.
 * Point arrays are preallocated; committing copies into the vertex buffers (no allocation).
 */
export class StripItem {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly u: StripUniforms;
  active = false;
  /** Point positions written by the owner, xyz per point, index 0 = head. */
  readonly px = new Float32Array(STRIP_POINTS * 3);
  /** Width multiplier per point. */
  readonly pw = new Float32Array(STRIP_POINTS);
  private readonly position: BufferAttribute;
  private readonly prev: BufferAttribute;
  private readonly next: BufferAttribute;
  private readonly along: BufferAttribute;

  constructor(mesh: Mesh<BufferGeometry, ShaderMaterial>, u: StripUniforms) {
    this.mesh = mesh;
    this.u = u;
    const g = mesh.geometry;
    this.position = g.getAttribute('position') as BufferAttribute;
    this.prev = g.getAttribute('aPrev') as BufferAttribute;
    this.next = g.getAttribute('aNext') as BufferAttribute;
    this.along = g.getAttribute('aAlong') as BufferAttribute;
  }

  point(i: number, x: number, y: number, z: number, width = 1): void {
    this.px[i * 3] = x;
    this.px[i * 3 + 1] = y;
    this.px[i * 3 + 2] = z;
    this.pw[i] = width;
  }

  /** Uploads the first `count` points (≥ 2) as the strip. */
  commit(count: number): void {
    const n = Math.min(Math.max(count, 0), STRIP_POINTS);
    if (n < 2) {
      this.mesh.geometry.setDrawRange(0, 0);
      return;
    }
    const pos = this.position.array as Float32Array;
    const prev = this.prev.array as Float32Array;
    const next = this.next.array as Float32Array;
    const along = this.along.array as Float32Array;
    const px = this.px;
    let dist = 0;
    for (let i = 0; i < n; i += 1) {
      const ip = i === 0 ? 0 : i - 1;
      const iN = i === n - 1 ? n - 1 : i + 1;
      if (i > 0) dist += Math.hypot(px[i * 3] - px[ip * 3], px[i * 3 + 1] - px[ip * 3 + 1], px[i * 3 + 2] - px[ip * 3 + 2]);
      const t = 1 - i / (n - 1);
      for (let s = 0; s < 2; s += 1) {
        const v = (i * 2 + s) * 3;
        pos[v] = px[i * 3];
        pos[v + 1] = px[i * 3 + 1];
        pos[v + 2] = px[i * 3 + 2];
        // Ends extrapolate so the strip keeps its width there.
        if (i === 0) {
          prev[v] = 2 * px[0] - px[3];
          prev[v + 1] = 2 * px[1] - px[4];
          prev[v + 2] = 2 * px[2] - px[5];
        } else {
          prev[v] = px[ip * 3];
          prev[v + 1] = px[ip * 3 + 1];
          prev[v + 2] = px[ip * 3 + 2];
        }
        if (i === n - 1) {
          next[v] = 2 * px[i * 3] - px[ip * 3];
          next[v + 1] = 2 * px[i * 3 + 1] - px[ip * 3 + 1];
          next[v + 2] = 2 * px[i * 3 + 2] - px[ip * 3 + 2];
        } else {
          next[v] = px[iN * 3];
          next[v + 1] = px[iN * 3 + 1];
          next[v + 2] = px[iN * 3 + 2];
        }
        along[v] = t;
        along[v + 1] = dist;
        along[v + 2] = this.pw[i];
      }
    }
    // prev/next are swapped on purpose: index 0 is the head, so "next" along the strip points
    // toward the tail; the shader only needs a consistent direction.
    this.position.needsUpdate = true;
    this.prev.needsUpdate = true;
    this.next.needsUpdate = true;
    this.along.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, (n - 1) * 6);
  }
}

export class StripPool {
  readonly group = new Group();
  private readonly items: StripItem[] = [];

  constructor(size: number, textures: VfxTextures) {
    this.group.name = 'vfx.strips';
    const index: number[] = [];
    for (let i = 0; i < STRIP_POINTS - 1; i += 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const side = new Float32Array(STRIP_POINTS * 2);
    for (let i = 0; i < STRIP_POINTS; i += 1) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
    }
    const base = new ShaderMaterial({
      vertexShader: glslVert(vert),
      fragmentShader: glsl(frag),
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      toneMapped: false,
      // Winding flips with the strip's direction on screen.
      side: DoubleSide,
    });
    for (let i = 0; i < size; i += 1) {
      const g = new BufferGeometry();
      const vcount = STRIP_POINTS * 2;
      g.setAttribute('position', new BufferAttribute(new Float32Array(vcount * 3), 3).setUsage(DynamicDrawUsage));
      g.setAttribute('aPrev', new BufferAttribute(new Float32Array(vcount * 3), 3).setUsage(DynamicDrawUsage));
      g.setAttribute('aNext', new BufferAttribute(new Float32Array(vcount * 3), 3).setUsage(DynamicDrawUsage));
      g.setAttribute('aAlong', new BufferAttribute(new Float32Array(vcount * 3), 3).setUsage(DynamicDrawUsage));
      g.setAttribute('aSide', new BufferAttribute(side, 1));
      g.setIndex(index);
      g.setDrawRange(0, 0);
      const uniforms = {
        uMode: { value: 0 },
        uColor: { value: new Color(1, 1, 1) },
        uRampRow: { value: 15 },
        uAge: { value: 0 },
        uOpacity: { value: 1 },
        uRunes: { value: 0 },
        uRuneSpacing: { value: 0.4 },
        uWidth: { value: 0.3 },
        uSeed: { value: 0 },
        uRamps: { value: textures.ramps },
        uNoise: { value: textures.noise },
        uAtlas: { value: textures.sprites },
        uAtlasGrid: { value: new Vector2(ATLAS_GRID[0], ATLAS_GRID[1]) },
      };
      const material = base.clone();
      material.uniforms = uniforms;
      const mesh = new Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 50;
      this.group.add(mesh);
      this.items.push(new StripItem(mesh, uniforms as unknown as StripUniforms));
    }
    base.dispose();
  }

  acquire(mode: StripMode): StripItem | null {
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (item.active) continue;
      item.active = true;
      const u = item.u;
      u.uMode.value = STRIP_MODE[mode];
      u.uAge.value = 0;
      u.uOpacity.value = 1;
      u.uRunes.value = 0;
      u.uColor.value.setRGB(1, 1, 1);
      item.mesh.geometry.setDrawRange(0, 0);
      item.mesh.visible = true;
      return item;
    }
    return null;
  }

  /** Strips not in use. */
  get free(): number {
    let n = 0;
    for (let i = 0; i < this.items.length; i += 1) if (!this.items[i].active) n += 1;
    return n;
  }

  release(item: StripItem): void {
    item.active = false;
    item.mesh.visible = false;
  }

  releaseAll(): void {
    for (const item of this.items) this.release(item);
  }

  dispose(): void {
    for (const item of this.items) {
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
    }
  }
}
