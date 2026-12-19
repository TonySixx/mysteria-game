/**
 * Shaders of the painted (2.5D) menu backdrop. Everything is placed in PAINTING space (px of the
 * 1672×941 painting, origin top-left) and projected straight to clip space with the same
 * cover-fit as the DOM painting (`object-fit: cover`, centred), so the canvas fades in over the
 * painting without a jump. No camera involved; shown exactly as painted (no tone mapping).
 *
 * Parallax: a layer at depth d (0 sky .. 1 nearest ledge) is offset by `d · uShift`.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from 'three';
import { PAINTED_SIZE, type PaintedCard, type PaintedGlow } from './paintedLayout';

export interface PaintedUniforms {
  /** Visible fraction of the painting per axis (cover fit): (min(1, A/I), min(1, I/A)). */
  uCover: { value: Vector2 };
  /** Parallax offset in painting px per unit of depth. */
  uShift: { value: Vector2 };
  uTime: { value: number };
  /** 0 = frozen (reduced motion / stills), 1 = full motion. */
  uMotion: { value: number };
  /** Screen px per painting px (point sprites). */
  uPxScale: { value: number };
}

export function createPaintedUniforms(): PaintedUniforms {
  return {
    uCover: { value: new Vector2(1, 1) },
    uShift: { value: new Vector2() },
    uTime: { value: 0 },
    uMotion: { value: 1 },
    uPxScale: { value: 1 },
  };
}

/** Writes the cover fit of a `width`×`height` px viewport (device px for `pxScale`). */
export function fitPainted(uniforms: PaintedUniforms, width: number, height: number, devicePixelRatio: number): void {
  const aspect = width / Math.max(1, height);
  const painting = PAINTED_SIZE[0] / PAINTED_SIZE[1];
  uniforms.uCover.value.set(Math.min(1, aspect / painting), Math.min(1, painting / aspect));
  uniforms.uPxScale.value = (height * devicePixelRatio) / (PAINTED_SIZE[1] * uniforms.uCover.value.y);
}

/** Painting px → clip space (shared by every layer). */
const PROJECT = /* glsl */ `
uniform vec2 uCover;
uniform vec2 uShift;
const vec2 PAINTING = vec2(${PAINTED_SIZE[0].toFixed(1)}, ${PAINTED_SIZE[1].toFixed(1)});
vec4 projectPainting(vec2 px) {
  vec2 s = 0.5 + (px / PAINTING - 0.5) / uCover;
  return vec4(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0, 0.0, 1.0);
}`;

const SCENE_VERT = /* glsl */ `
uniform vec2 uCover;
varying vec2 vP; // painting uv, origin top-left
void main() {
  vec2 s = vec2(uv.x, 1.0 - uv.y);
  vP = 0.5 + (s - 0.5) * uCover;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;

const SCENE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uAux;
uniform vec2 uShift;
uniform float uTime;
uniform float uMotion;
uniform vec4 uCrystal; // centre (uv), radii (uv)
varying vec2 vP;
const vec2 PAINTING = vec2(${PAINTED_SIZE[0].toFixed(1)}, ${PAINTED_SIZE[1].toFixed(1)});

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  // texture rows run bottom-up (flipY): painting uv (top-left origin) → texture uv
  vec2 p = vP;
  float depth = texture2D(uAux, vec2(p.x, 1.0 - p.y)).r;
  vec2 q = p - uShift * depth / PAINTING;
  vec3 aux = texture2D(uAux, vec2(q.x, 1.0 - q.y)).rgb;
  // slow nebula / aurora drift: a gentle flow distortion on the sky only
  float t = uTime * uMotion;
  vec2 flow = vec2(sin(q.y * 9.0 + t * 0.21) + 0.6 * sin(q.x * 5.0 - t * 0.13), cos(q.x * 7.0 + t * 0.17) + 0.6 * sin(q.y * 4.0 + t * 0.11));
  q += flow * aux.b * uMotion * vec2(0.0011, 0.0016);
  vec3 col = texture2D(uMap, vec2(q.x, 1.0 - q.y)).rgb;
  // living glow: emissive areas breathe in a slow travelling wave
  float wave = 0.5 + 0.5 * sin(t * 1.05 - (q.x * 8.0 + q.y * 5.0));
  col *= 1.0 + aux.g * uMotion * (0.06 + 0.22 * wave);
  // crystal sheen: a soft band sweeping up the crystal every few seconds
  vec2 c = (q - uCrystal.xy) / uCrystal.zw;
  float zone = 1.0 - smoothstep(0.7, 1.0, length(c));
  float sweep = fract(t * 0.09) * 3.0 - 1.0;
  float band = smoothstep(0.22, 0.0, abs(-c.y + c.x * 0.35 - sweep));
  col += aux.g * zone * band * uMotion * vec3(0.35, 0.75, 0.8);
  // star twinkle on the sky
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  vec2 cell = floor(q * PAINTING * 0.5);
  float tw = sin(t * (1.3 + 2.5 * hash(cell)) + 6.2831 * hash(cell + 7.0));
  col *= 1.0 + smoothstep(0.55, 0.85, l) * aux.b * uMotion * 0.3 * tw;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function paintedSceneMaterial(map: Texture, aux: Texture, uniforms: PaintedUniforms, crystal: PaintedGlow): ShaderMaterial {
  return new ShaderMaterial({
    name: 'painted-scene',
    vertexShader: SCENE_VERT,
    fragmentShader: SCENE_FRAG,
    uniforms: {
      ...uniforms,
      uMap: { value: map },
      uAux: { value: aux },
      uCrystal: {
        value: new Vector4(
          crystal.center[0] / PAINTED_SIZE[0],
          crystal.center[1] / PAINTED_SIZE[1],
          (crystal.radius[0] * 0.75) / PAINTED_SIZE[0],
          crystal.radius[1] / PAINTED_SIZE[1],
        ),
      },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

const CARD_VERT = /* glsl */ `
${PROJECT}
uniform vec4 uRect;   // x0, y0, x1, y1 (painting px)
uniform float uDepth;
uniform vec3 uFloat;  // dx, dy (painting px), rotation (rad)
varying vec2 vUv;
void main() {
  vUv = uv;
  vec2 size = uRect.zw - uRect.xy;
  vec2 local = vec2(position.x, -position.y) * size;
  float cs = cos(uFloat.z), sn = sin(uFloat.z);
  local = vec2(cs * local.x - sn * local.y, sn * local.x + cs * local.y);
  vec2 px = (uRect.xy + uRect.zw) * 0.5 + local + uFloat.xy + uShift * uDepth;
  gl_Position = projectPainting(px);
}`;

const CARD_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uMap, vUv);
  gl_FragColor = c;
  #include <colorspace_fragment>
}`;

export interface CardFloat {
  uFloat: { value: Vector3 };
}

export function paintedCardMaterial(map: Texture, uniforms: PaintedUniforms, card: PaintedCard): ShaderMaterial & { uniforms: CardFloat } {
  return new ShaderMaterial({
    name: `painted-card-${card.id}`,
    vertexShader: CARD_VERT,
    fragmentShader: CARD_FRAG,
    uniforms: {
      uCover: uniforms.uCover,
      uShift: uniforms.uShift,
      uMap: { value: map },
      uRect: { value: new Vector4(...card.rect) },
      uDepth: { value: card.depth },
      uFloat: { value: new Vector3() },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }) as ShaderMaterial & { uniforms: CardFloat };
}

const GLOW_VERT = /* glsl */ `
${PROJECT}
uniform vec2 uCenter;
uniform vec2 uRadius;
uniform float uDepth;
varying vec2 vC;
void main() {
  vC = position.xy * 2.0; // -1..1 across the ellipse
  vec2 px = uCenter + vec2(position.x, -position.y) * 2.0 * uRadius + uShift * uDepth;
  gl_Position = projectPainting(px);
}`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
uniform float uTime;
uniform float uMotion;
uniform float uPhase;
varying vec2 vC;
void main() {
  float r = length(vC);
  float a = pow(max(0.0, 1.0 - r), 2.2);
  float pulse = 0.72 + 0.28 * sin(uTime * uMotion * 0.85 + uPhase);
  gl_FragColor = vec4(uColor * a * uStrength * mix(0.86, pulse, uMotion), 1.0);
  #include <colorspace_fragment>
}`;

export function paintedGlowMaterial(uniforms: PaintedUniforms, glow: PaintedGlow, depth: number, phase: number): ShaderMaterial {
  return new ShaderMaterial({
    name: `painted-glow-${glow.id}`,
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uCover: uniforms.uCover,
      uShift: uniforms.uShift,
      uTime: uniforms.uTime,
      uMotion: uniforms.uMotion,
      uCenter: { value: new Vector2(...glow.center) },
      uRadius: { value: new Vector2(...glow.radius) },
      uDepth: { value: depth },
      uColor: { value: new Color(glow.color) },
      uStrength: { value: glow.strength },
      uPhase: { value: phase },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

const MOTE_VERT = /* glsl */ `
${PROJECT}
uniform float uTime;
uniform float uMotion;
uniform float uPxScale;
attribute vec4 aMote;   // x, y (painting px), rise speed (px/s), phase
attribute vec3 aColor;
varying vec3 vColor;
varying float vFade;
void main() {
  float t = uTime * uMotion;
  float span = 520.0;
  float y = aMote.y - mod(t * aMote.z + aMote.w * span, span);
  float x = aMote.x + sin(t * 0.6 + aMote.w * 6.2831) * 14.0;
  float life = (aMote.y - y) / span; // 0 at birth .. 1 at the top of its rise
  vFade = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.7, 1.0, life));
  vColor = aColor;
  float depth = clamp((y - 300.0) / 641.0, 0.2, 0.9);
  gl_Position = projectPainting(vec2(x, y) + uShift * depth);
  gl_PointSize = (3.0 + 4.0 * fract(aMote.w * 13.7)) * uPxScale;
}`;

const MOTE_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vFade;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - r), 2.0) * vFade;
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <colorspace_fragment>
}`;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Drifting light motes rising over the dais and ledges (deterministic layout). */
export function paintedMotesGeometry(count: number, colors: readonly string[], seed = 11): BufferGeometry {
  const rand = mulberry32(seed);
  const motes = new Float32Array(count * 4);
  const tint = new Float32Array(count * 3);
  const c = new Color();
  for (let i = 0; i < count; i += 1) {
    motes[i * 4] = 280 + rand() * 1392;
    motes[i * 4 + 1] = 640 + rand() * 300;
    motes[i * 4 + 2] = 10 + rand() * 18;
    motes[i * 4 + 3] = rand();
    c.set(colors[i % colors.length]).multiplyScalar(0.55 + rand() * 0.45);
    tint.set([c.r, c.g, c.b], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aMote', new BufferAttribute(motes, 4));
  g.setAttribute('aColor', new BufferAttribute(tint, 3));
  return g;
}

export function paintedMotesMaterial(uniforms: PaintedUniforms): ShaderMaterial {
  return new ShaderMaterial({
    name: 'painted-motes',
    vertexShader: MOTE_VERT,
    fragmentShader: MOTE_FRAG,
    uniforms: { uCover: uniforms.uCover, uShift: uniforms.uShift, uTime: uniforms.uTime, uMotion: uniforms.uMotion, uPxScale: uniforms.uPxScale },
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

/** Gentle float of a card: dx, dy (painting px), rotation (rad) at time `t`. */
export function cardFloatAt(t: number, index: number, out: Vector3): Vector3 {
  const phase = index * 1.83;
  return out.set(Math.sin(t * 0.37 + phase) * 2.0, Math.sin(t * 0.58 + phase * 1.3) * 4.5, Math.sin(t * 0.41 + phase * 1.7) * 0.009);
}

/** Pointer / gyro parallax state (−1..1 per axis), eased toward the latest input or an idle sway. */
export interface ParallaxState {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  /** Time (s, performance clock) of the last pointer / gyro input; −∞ = none yet. */
  lastInput: number;
  /** Gyro pitch at the first reading (the way the phone is held). */
  baseBeta: number | null;
}

export function createParallaxState(): ParallaxState {
  return { x: 0, y: 0, targetX: 0, targetY: 0, lastInput: Number.NEGATIVE_INFINITY, baseBeta: null };
}

export function parallaxFromPointer(state: ParallaxState, clientX: number, clientY: number, width: number, height: number, now: number): void {
  state.targetX = Math.max(-1, Math.min(1, (clientX / Math.max(1, width)) * 2 - 1));
  state.targetY = Math.max(-1, Math.min(1, (clientY / Math.max(1, height)) * 2 - 1));
  state.lastInput = now;
}

export function parallaxFromGyro(state: ParallaxState, gamma: number | null, beta: number | null, now: number): void {
  if (gamma === null || beta === null) return;
  if (state.baseBeta === null) state.baseBeta = beta;
  state.targetX = Math.max(-1, Math.min(1, gamma / 25));
  state.targetY = Math.max(-1, Math.min(1, (beta - state.baseBeta) / 25));
  state.lastInput = now;
}

/** Parallax amplitude at depth 1 (painting px) for a full pointer deflection. */
export const PARALLAX_PX: readonly [number, number] = [12, 6];

/**
 * Advances the parallax (critically damped toward the target; idle sway when no input for a few
 * seconds) and writes time, motion and the layer shift into the uniforms.
 */
export function tickPainted(uniforms: PaintedUniforms, state: ParallaxState, time: number, dt: number, motion: number, now: number, fixed?: readonly [number, number]): void {
  if (fixed) {
    state.x = fixed[0];
    state.y = fixed[1];
  } else if (motion > 0) {
    if (now - state.lastInput > 3) {
      state.targetX = 0.4 * Math.sin(time * 0.13);
      state.targetY = 0.25 * Math.sin(time * 0.09 + 1.1);
    }
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 2.2);
    state.x += (state.targetX - state.x) * k;
    state.y += (state.targetY - state.y) * k;
  } else {
    state.x = 0;
    state.y = 0;
  }
  uniforms.uTime.value = time;
  uniforms.uMotion.value = motion;
  uniforms.uShift.value.set(-state.x * PARALLAX_PX[0], -state.y * PARALLAX_PX[1]);
}
