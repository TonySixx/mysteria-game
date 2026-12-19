import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
  Vector3,
  type ColorRepresentation,
  type Texture,
} from 'three';
import { glsl } from '../shaders';
import vert from '../shaders/aim.vert.glsl?raw';
import frag from '../shaders/aim.frag.glsl?raw';
import { ATLAS_GRID } from '../textures/vfxTextures';

const SEGMENTS = 64;
let sharedGeometry: BufferGeometry | null = null;

/** One strip of 64 segments (aT 0…1 along, aSide −1 / +1 across); the curve lives in uniforms. */
function aimGeometry(): BufferGeometry {
  if (sharedGeometry) return sharedGeometry;
  const n = SEGMENTS + 1;
  const t = new Float32Array(n * 2);
  const side = new Float32Array(n * 2);
  const position = new Float32Array(n * 2 * 3);
  for (let i = 0; i < n; i += 1) {
    t[i * 2] = i / SEGMENTS;
    t[i * 2 + 1] = i / SEGMENTS;
    side[i * 2] = -1;
    side[i * 2 + 1] = 1;
  }
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i += 1) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('aT', new BufferAttribute(t, 1));
  g.setAttribute('aSide', new BufferAttribute(side, 1));
  g.setIndex(index);
  sharedGeometry = g;
  return g;
}

export interface AimRibbonUniforms {
  uP0: { value: Vector3 };
  uP1: { value: Vector3 };
  uP2: { value: Vector3 };
  uP3: { value: Vector3 };
  uWidth: { value: number };
  uLength: { value: number };
  uHead: { value: number };
  uTail: { value: number };
  uTime: { value: number };
  uOpacity: { value: number };
  uSeed: { value: number };
  uColor: { value: Color };
  uAtlas: { value: Texture };
  uAtlasGrid: { value: Vector2 };
}

/**
 * The aim ribbon (battlefield reference): a broad translucent band in the side colour with an
 * ink edge and rune glyphs, arcing from the caster up and over to the target, with a hot leading
 * head. The runtime plays it for `aim.show`; the board can use the same look for the player's
 * live drag-aim arrow:
 *
 * ```ts
 * const aim = new AimRibbon(vfxTextures(tier === 'low').sprites, '#2EE6D6');
 * scene.add(aim.mesh);
 * // each frame: aim.setPath(heroPoint, pointerPoint); aim.setDraw(1, 0); aim.update(dt);
 * ```
 *
 * The curve is evaluated on the GPU (four control points), so moving it is free of allocations.
 * Width 0.55 world units by default; colours linear (`setColor`). Render order 49.
 */
export class AimRibbon {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly u: AimRibbonUniforms;
  private readonly dir = new Vector3();
  private readonly side = new Vector3();
  private readonly prev = new Vector3();
  private readonly cur = new Vector3();

  constructor(atlas: Texture, color: ColorRepresentation = '#E83FCB', width = 0.55) {
    this.u = {
      uP0: { value: new Vector3() },
      uP1: { value: new Vector3() },
      uP2: { value: new Vector3() },
      uP3: { value: new Vector3() },
      uWidth: { value: width },
      uLength: { value: 1 },
      uHead: { value: 1 },
      uTail: { value: 0 },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uSeed: { value: Math.random() },
      uColor: { value: new Color(color) },
      uAtlas: { value: atlas },
      uAtlasGrid: { value: new Vector2(ATLAS_GRID[0], ATLAS_GRID[1]) },
    };
    const material = new ShaderMaterial({
      name: 'vfx.aimRibbon',
      vertexShader: vert,
      fragmentShader: glsl(frag),
      uniforms: this.u as unknown as Record<string, { value: unknown }>,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      side: DoubleSide,
      toneMapped: true,
    });
    this.mesh = new Mesh(aimGeometry(), material);
    this.mesh.name = 'vfx.aimRibbon';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 49;
  }

  /**
   * The arc from `from` to `to`: up by `arc` (default 1.1 + 0.22 × distance) and swept sideways
   * into a C like the reference, by `bend` world units (default 0.32 × distance, bulging away from
   * the side the target lies on; negative flips it).
   */
  setPath(from: Vector3, to: Vector3, arc?: number, bend?: number): void {
    const u = this.u;
    const d = this.dir.subVectors(to, from);
    const dist = d.length();
    const h = arc ?? 1.1 + 0.22 * dist;
    this.side.set(-d.z, 0, d.x);
    if (this.side.lengthSq() > 1e-6) {
      // Bulge away from the target's side (towards +x for a straight shot).
      const away = d.x > 0.05 ? -1 : 1;
      this.side.normalize();
      if (Math.sign(this.side.x || 1) !== away) this.side.negate();
      this.side.multiplyScalar(bend ?? 0.32 * dist);
    }
    u.uP0.value.copy(from);
    u.uP3.value.copy(to);
    u.uP1.value.copy(from).addScaledVector(d, 0.2).addScaledVector(this.side, 1).y += h;
    u.uP2.value.copy(to).addScaledVector(d, -0.25).addScaledVector(this.side, 0.75).y += h * 0.85;
    // Length by a coarse polyline (rune spacing in world units).
    let len = 0;
    this.prev.copy(from);
    for (let i = 1; i <= 8; i += 1) {
      bezierAt(this.cur, u.uP0.value, u.uP1.value, u.uP2.value, u.uP3.value, i / 8);
      len += this.cur.distanceTo(this.prev);
      this.prev.copy(this.cur);
    }
    u.uLength.value = Math.max(len, 0.01);
  }

  /** Drawn from the caster up to `head` (0…1), cleared behind up to `tail` (0…1). */
  setDraw(head: number, tail: number): void {
    this.u.uHead.value = Math.min(1, Math.max(0, head));
    this.u.uTail.value = Math.min(1, Math.max(0, tail));
  }

  /** Point on the curve at `t` (e.g. the head, for a glow or a projectile). */
  pointAt(out: Vector3, t: number): Vector3 {
    const u = this.u;
    return bezierAt(out, u.uP0.value, u.uP1.value, u.uP2.value, u.uP3.value, t);
  }

  setColor(color: Color): void {
    this.u.uColor.value.copy(color);
  }

  update(dt: number): void {
    this.u.uTime.value += dt;
  }

  dispose(): void {
    this.mesh.material.dispose();
  }
}

function bezierAt(out: Vector3, p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3, t: number): Vector3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return out.set(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y, a * p0.z + b * p1.z + c * p2.z + d * p3.z);
}
