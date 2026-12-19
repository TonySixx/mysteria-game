import {
  CustomBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Color,
} from 'three';
import { NUMBER_COLORS } from '../../themes';
import { linearColor } from '../core/colors';
import { glsl, glslVert } from '../shaders';
import vert from '../shaders/numbers.vert.glsl?raw';
import frag from '../shaders/numbers.frag.glsl?raw';
import { DIGIT_HEIGHT_IN_CELLS, glyphAtlas, NUMBER_GLYPHS, NUMBER_GRID, type GlyphAtlas } from './glyphAtlas';

export type NumberKind = keyof typeof NUMBER_COLORS;
/** `number.float` variants: fatigue (red with a skull), miss (white "MISS"), debuff (violet). */
export type NumberVariant = 'fatigue' | 'miss' | 'debuff';

/** Starburst / fill palette index in the shader: damage, heal, buff, mana, debuff, miss. */
const STYLE_INDEX = { damage: 0, heal: 1, buff: 2, mana: 3, debuff: 4, miss: 5 } as const;
const VARIANT_COLORS: Record<'debuff' | 'miss', string> = { debuff: '#B26BFF', miss: '#F4F1FF' };
const CAPACITY = 192;
const LIFE = 1.3;
/** Digit height: fraction of the viewport height, with a floor for phones (CSS px). */
const DIGIT_VH = 0.066;
const DIGIT_MIN_PX = 30;
/** Letter spacing of the comic numbers (Lilita is wide; tighter reads punchier). */
const TRACKING = 0.88;

interface Recent {
  key: string;
  time: number;
  count: number;
}

/**
 * Comic damage / heal / buff / mana numbers (style bible: Lilita One, thick dark outline,
 * slight tilt, pop-and-settle over a small starburst, then rise and fade). One instanced draw
 * for every number on screen, sized in screen pixels, colours <= 1 so bloom never smears them.
 */
export class NumberSystem {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly atlas: GlyphAtlas;
  private readonly anchor: InstancedBufferAttribute;
  private readonly a: InstancedBufferAttribute;
  private readonly b: InstancedBufferAttribute;
  private readonly color: InstancedBufferAttribute;
  private cursor = 0;
  private time = 0;
  private lastDeath = 0;
  private readonly recent: Recent[] = [];
  private seed = 1;

  constructor() {
    this.atlas = glyphAtlas();
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    this.anchor = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    this.a = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.b = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.color = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    // Born dead.
    for (let i = 0; i < CAPACITY; i += 1) this.b.setXYZW(i, -100, 0.001, 0, 0);
    geometry.setAttribute('iAnchor', this.anchor);
    geometry.setAttribute('iA', this.a);
    geometry.setAttribute('iB', this.b);
    geometry.setAttribute('iColor', this.color);
    geometry.instanceCount = CAPACITY;
    const material = new ShaderMaterial({
      vertexShader: glslVert(vert),
      fragmentShader: glsl(frag),
      uniforms: {
        uTime: { value: 0 },
        uViewport: { value: new Vector2(1920, 1080) },
        uEm: { value: 90 },
        uGrid: { value: new Vector2(NUMBER_GRID.columns, NUMBER_GRID.rows) },
        uAtlas: { value: this.atlas.texture },
        uOutline: { value: linearColor('#2A0A22').clone() },
        uShadowOffset: { value: new Vector2(0.006, -0.009) },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'vfx.numbers';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
    this.mesh.visible = false;
  }

  /**
   * Pops a number at a world point. `key` groups numbers on one target: a second number within
   * 0.35 s stacks above the first instead of overlapping it.
   */
  spawn(point: Vector3, value: number, kind: NumberKind, rate = 1, key = '', variant?: NumberVariant): void {
    const life = LIFE / Math.max(0.25, rate);
    const magnitude = Math.round(Math.abs(value));
    const negative = kind === 'damage' || variant === 'debuff' || value < 0;
    const text = variant === 'miss' ? 'MISS' : variant === 'fatigue' ? `@-${magnitude}` : `${negative ? '-' : '+'}${magnitude}`;
    const style = variant === 'miss' ? STYLE_INDEX.miss : variant === 'debuff' ? STYLE_INDEX.debuff : STYLE_INDEX[kind];
    let stack = 0;
    if (key) {
      let rec = this.recent.find((r) => r.key === key);
      if (rec && this.time - rec.time < 0.35) {
        rec.count += 1;
        rec.time = this.time;
        stack = rec.count * 0.62;
      } else {
        if (!rec) {
          rec = { key, time: this.time, count: 0 };
          if (this.recent.length > 24) this.recent.shift();
          this.recent.push(rec);
        }
        rec.time = this.time;
        rec.count = 0;
      }
    }
    const fill: Color = linearColor(variant === 'miss' || variant === 'debuff' ? VARIANT_COLORS[variant] : NUMBER_COLORS[kind]);
    this.seed = (this.seed * 16807) % 2147483647;
    const rnd = (this.seed % 1000) / 1000;
    const rotation = (rnd - 0.5) * 0.28;
    // Layout: centred, tracked.
    let width = 0;
    for (let c = 0; c < text.length; c += 1) width += this.advance(text[c]) * TRACKING;
    // Starburst behind the number.
    this.write(point, 0, -1, rotation * 0.5, Math.max(0.9, text.length * 0.36), life, rnd, stack, fill, style);
    let x = -width / 2;
    for (let c = 0; c < text.length; c += 1) {
      const ch = text[c];
      const adv = this.advance(ch) * TRACKING;
      this.write(point, x + adv / 2, NUMBER_GLYPHS.indexOf(ch), rotation, 1, life, rnd, stack, fill, style);
      x += adv;
    }
    this.anchor.needsUpdate = true;
    this.a.needsUpdate = true;
    this.b.needsUpdate = true;
    this.color.needsUpdate = true;
    this.lastDeath = Math.max(this.lastDeath, this.time + life);
    this.mesh.visible = true;
  }

  private advance(ch: string): number {
    const i = NUMBER_GLYPHS.indexOf(ch);
    return i >= 0 ? this.atlas.advance[i] : 0.5;
  }

  private write(point: Vector3, x: number, glyph: number, rotation: number, scale: number, life: number, seed: number, stack: number, fill: Color, style: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % CAPACITY;
    this.anchor.setXYZ(i, point.x, point.y, point.z);
    this.a.setXYZW(i, x, glyph, rotation, scale);
    this.b.setXYZW(i, this.time, life, seed, stack);
    this.color.setXYZW(i, fill.r, fill.g, fill.b, style);
  }

  /** Advances the number clock; `viewport` in CSS pixels. */
  update(dt: number, viewportWidth: number, viewportHeight: number): void {
    this.time += dt;
    const u = this.mesh.material.uniforms;
    u.uTime.value = this.time;
    (u.uViewport.value as Vector2).set(viewportWidth, viewportHeight);
    const digitPx = Math.max(DIGIT_MIN_PX, viewportHeight * DIGIT_VH);
    u.uEm.value = digitPx / DIGIT_HEIGHT_IN_CELLS;
    this.mesh.visible = this.time < this.lastDeath && this.atlas.ready;
  }

  clear(): void {
    for (let i = 0; i < CAPACITY; i += 1) this.b.setXYZW(i, -100, 0.001, 0, 0);
    this.b.needsUpdate = true;
    this.lastDeath = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
