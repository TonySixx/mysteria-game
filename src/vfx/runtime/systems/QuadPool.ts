import {
  Color,
  CustomBlending,
  DoubleSide,
  Group,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/quad.vert.glsl?raw';
import frag from '../shaders/quad.frag.glsl?raw';
import type { VfxTextures } from '../textures/vfxTextures';
import { ATLAS_GRID } from '../textures/vfxTextures';

/** Shader modes of quad.frag.glsl. */
export const QUAD_MODE = {
  glow: 0,
  starburst: 1,
  cross: 2,
  ring: 3,
  shockwave: 4,
  sigil: 5,
  scorch: 6,
  frost: 7,
  crack: 8,
  holyGlyph: 9,
  lightPool: 10,
  godRays: 11,
  orb: 12,
  sprite: 13,
  column: 14,
  rays: 15,
} as const;

export type QuadMode = keyof typeof QUAD_MODE;

/** `uFloorY` value that turns the floor clamp off (ground decals). */
const NO_FLOOR = -100;
/** Floor plane for standing cards: just above the table surface (GROUND_Y 0.025). */
const CARD_FLOOR_Y = 0.08;

export const QUAD_ORIENT = { ground: 0, billboard: 1, aligned: 2, upright: 3 } as const;

export interface QuadUniforms {
  uCenter: { value: Vector3 };
  uSize: { value: Vector2 };
  uRot: { value: number };
  uOrient: { value: number };
  uDir: { value: Vector3 };
  /** Depth-test bias toward the camera along the view ray (world units; < 0 = behind). Footprint unchanged. */
  uCameraBias: { value: number };
  /** Standing cards never test depth below this height (no clipping into the table); < −50 = off. */
  uFloorY: { value: number };
  uMode: { value: number };
  uP: { value: number };
  uAge: { value: number };
  uColor: { value: Color };
  uColor2: { value: Color };
  uRampRow: { value: number };
  uSeed: { value: number };
  uParams: { value: Vector4 };
  uOpacity: { value: number };
  uCell: { value: number };
}

/** Controller that animates a quad and can give it up when the pool is short (`TimedQuads`). */
export interface QuadOwner {
  stolen(item: QuadItem): void;
}

export interface QuadItem {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly u: QuadUniforms;
  active: boolean;
  mode: QuadMode;
  /** Set by the controller animating it; quads with an owner can be stolen in its tail. */
  owner: QuadOwner | null;
}

/**
 * Quads that may give way when the pool is exhausted: lingering ground marks first (2), then
 * build-ups and auras (1). Flashes and rings (0) only in their fade.
 */
const TAIL_WEIGHT: Partial<Record<QuadMode, number>> = { scorch: 2, frost: 2, crack: 2, lightPool: 2, holyGlyph: 1, column: 1, godRays: 1, sigil: 1 };
/** Requests that are a hit landing (impacts have priority over tails everywhere). */
const IMPACT_MODES: ReadonlySet<QuadMode> = new Set<QuadMode>(['starburst', 'glow', 'cross', 'ring', 'rays', 'shockwave', 'orb', 'sprite']);

/**
 * Pool of effect quads (flash, shockwave, sigil, decals, light pools, god-rays, projectile
 * heads). Each quad owns its material instance (its own uniforms) but all share one compiled
 * program and one geometry. Exhaustion returns null: the caller skips the layer (budgets).
 */
export class QuadPool {
  readonly group = new Group();
  private readonly items: QuadItem[] = [];
  private readonly geometry = new PlaneGeometry(1, 1);

  constructor(size: number, textures: VfxTextures) {
    this.group.name = 'vfx.quads';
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
      toneMapped: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      side: DoubleSide,
    });
    for (let i = 0; i < size; i += 1) {
      const uniforms = {
        uCenter: { value: new Vector3() },
        uSize: { value: new Vector2(1, 1) },
        uRot: { value: 0 },
        uOrient: { value: 0 },
        uDir: { value: new Vector3(1, 0, 0) },
        uCameraBias: { value: 0 },
        uFloorY: { value: NO_FLOOR },
        uMode: { value: 0 },
        uP: { value: 0 },
        uAge: { value: 0 },
        uColor: { value: new Color(1, 1, 1) },
        uColor2: { value: new Color(1, 1, 1) },
        uRampRow: { value: 15 },
        uSeed: { value: 0 },
        uParams: { value: new Vector4() },
        uOpacity: { value: 1 },
        uCell: { value: 0 },
        uRamps: { value: textures.ramps },
        uNoise: { value: textures.noise },
        uAtlas: { value: textures.sprites },
        uAtlasGrid: { value: new Vector2(ATLAS_GRID[0], ATLAS_GRID[1]) },
      };
      const material = base.clone();
      material.uniforms = uniforms;
      const mesh = new Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 50;
      this.group.add(mesh);
      this.items.push({ mesh, u: uniforms as unknown as QuadUniforms, active: false, mode: 'glow', owner: null });
    }
    base.dispose();
  }

  /** Takes a free quad and resets it to defaults, or null when the pool is exhausted. */
  acquire(mode: QuadMode, orient: keyof typeof QUAD_ORIENT, renderOrder = 50): QuadItem | null {
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (item.active) continue;
      return this.arm(item, mode, orient, renderOrder);
    }
    const victim = this.victimFor(mode);
    if (!victim) return null;
    victim.owner?.stolen(victim);
    this.release(victim);
    this.steals += 1;
    return this.arm(victim, mode, orient, renderOrder);
  }

  /** Quads taken from tails since creation (diagnostics). */
  steals = 0;

  /**
   * The quad to give up for `mode` when the pool is exhausted: the most finished tail; impacts
   * may also take a flash that is already fading. Only owned (timed) quads can be stolen.
   */
  private victimFor(mode: QuadMode): QuadItem | null {
    const impact = IMPACT_MODES.has(mode);
    let best: QuadItem | null = null;
    let bestScore = -1;
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      if (!item.active || !item.owner) continue;
      const weight = TAIL_WEIGHT[item.mode] ?? 0;
      const p = item.u.uP.value;
      if (impact ? weight === 0 && p < 0.5 : weight < 2) continue;
      const score = weight * 2 + p;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  private arm(item: QuadItem, mode: QuadMode, orient: keyof typeof QUAD_ORIENT, renderOrder: number): QuadItem {
    {
      item.active = true;
      item.mode = mode;
      item.owner = null;
      const u = item.u;
      u.uMode.value = QUAD_MODE[mode];
      u.uOrient.value = QUAD_ORIENT[orient];
      u.uRot.value = 0;
      u.uP.value = 0;
      u.uAge.value = 0;
      u.uOpacity.value = 1;
      u.uParams.value.set(0, 0, 0, 1);
      // Standing cards: tested ~a token radius nearer (they draw over the token they belong to,
      // not into it) and never below the table (review M2). Ground decals test plain depth.
      u.uCameraBias.value = orient === 'ground' ? 0 : orient === 'upright' ? 0.9 : orient === 'aligned' ? 0.7 : 1.0;
      u.uFloorY.value = orient === 'ground' ? NO_FLOOR : CARD_FLOOR_Y;
      u.uSeed.value = 0;
      u.uCell.value = 0;
      u.uDir.value.set(1, 0, 0);
      u.uColor.value.setRGB(1, 1, 1);
      u.uColor2.value.setRGB(1, 1, 1);
      item.mesh.renderOrder = renderOrder;
      item.mesh.material.depthTest = true;
      item.mesh.visible = true;
      return item;
    }
  }

  release(item: QuadItem): void {
    item.active = false;
    item.owner = null;
    item.mesh.visible = false;
  }

  releaseAll(): void {
    for (const item of this.items) this.release(item);
  }

  get activeCount(): number {
    let n = 0;
    for (const item of this.items) if (item.active) n += 1;
    return n;
  }

  dispose(): void {
    this.geometry.dispose();
    for (const item of this.items) item.mesh.material.dispose();
  }
}
