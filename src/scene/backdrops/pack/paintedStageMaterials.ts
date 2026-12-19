/**
 * Painted (2.5D) pack stage: the clean pack-opening plate split into three layers (nebula sky,
 * floating rocks, rune platform; tools/blender/pack/split_stage.py) and hung in WORLD space as
 * camera-facing quads of the reference shot. Every layer covers exactly the reference camera's
 * frame at its own distance, so at rest the layers compose the plate pixel for pixel and the
 * stage layer's rune disc sits under the tome anchor; when the camera drifts, follows the
 * pointer, pushes in (legendary) or dollies to the tome (`focus`, phones) the layers part with
 * true perspective. Shown exactly as painted (no tone mapping); drawn first, without depth, so
 * the 3D tome, cards and effects always sit on top. Out of the plate (wider or taller screens,
 * camera moves) the nebula repeats mirrored and the stone fades out.
 */
import { CustomBlending, Matrix4, OneMinusSrcAlphaFactor, Quaternion, ShaderMaterial, SrcAlphaFactor, Vector3, Vector4, type Texture } from 'three';
import { STAGE_DISC, STAGE_PLATE_SIZE } from './paintedStageLayout';
import { PACK_CAMERA } from './packSpec';

export type StageLayer = 'sky' | 'rocks' | 'stage';

/** Distance (m, along the reference view axis) of each layer; the stage layer is set by the tome anchor. */
export const LAYER_DISTANCE: Record<Exclude<StageLayer, 'stage'>, number> = { sky: 90, rocks: 34 };
/** Each layer quad spans this many plate frames per axis (mirrored beyond the plate). */
export const LAYER_OVERSIZE = 3;

const DEG = Math.PI / 180;

/** Reference camera frame: eye, orientation, focal length and lens shift of PACK_CAMERA at the plate aspect. */
export function referenceFrame() {
  const eye = new Vector3(...PACK_CAMERA.position);
  const target = new Vector3(...PACK_CAMERA.target);
  const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0)));
  const forward = target.clone().sub(eye).normalize();
  return { eye, quaternion, forward, f: 1 / Math.tan((PACK_CAMERA.fov * DEG) / 2), aspect: STAGE_PLATE_SIZE[0] / STAGE_PLATE_SIZE[1] };
}

/** Distance of `point` along the reference view axis (the depth of the stage layer for the tome anchor). */
export function viewDistance(point: Vector3): number {
  const { eye, forward } = referenceFrame();
  return point.clone().sub(eye).dot(forward);
}

/** Local placement (in the reference camera's frame) of a layer quad at `distance`. */
export function layerPlacement(distance: number): { position: [number, number, number]; scale: [number, number, number] } {
  const { f, aspect } = referenceFrame();
  const sx = (2 * PACK_CAMERA.shift[0]) / aspect; // projection e[8]
  const sy = 2 * PACK_CAMERA.shift[1]; // projection e[9]
  return {
    position: [(distance * sx * aspect) / f, (distance * sy) / f, -distance],
    scale: [((2 * distance * aspect) / f) * LAYER_OVERSIZE, ((2 * distance) / f) * LAYER_OVERSIZE, 1],
  };
}

export interface StageUniforms {
  uTime: { value: number };
  /** 0 = frozen (reduced motion / stills), 1 = full motion. */
  uMotion: { value: number };
}

export function createStageUniforms(): StageUniforms {
  return { uTime: { value: 0 }, uMotion: { value: 1 } };
}

const VERT = /* glsl */ `
varying vec2 vP; // plate uv (origin bottom-left), unbounded
void main() {
  vP = (uv - 0.5) * ${LAYER_OVERSIZE.toFixed(1)} + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const COMMON = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uMaps;
uniform float uTime;
uniform float uMotion;
varying vec2 vP;
const vec2 PLATE = vec2(${STAGE_PLATE_SIZE[0].toFixed(1)}, ${STAGE_PLATE_SIZE[1].toFixed(1)});
vec2 mirrorUv(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
// 1 inside the plate, fading to 0 within w (uv) outside it (mirrored stone would show twins)
float insidePlate(vec2 p, float w) {
  vec2 o = max(-p, p - 1.0);
  return 1.0 - smoothstep(0.0, w, max(o.x, o.y));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const SKY_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uFill;
void main() {
  vec2 q = mirrorUv(vP);
  float t = uTime * uMotion;
  vec2 flow = vec2(sin(q.y * 9.0 + t * 0.21) + 0.6 * sin(q.x * 5.0 - t * 0.13), cos(q.x * 7.0 + t * 0.17) + 0.6 * sin(q.y * 4.0 + t * 0.11));
  q += flow * uMotion * vec2(0.0011, 0.0016);
  vec3 m = texture2D(uMaps, q).rgb;
  // the plate's own sky where it is sky (and on the soft mask edges), the continued nebula behind stone
  vec3 col = mix(texture2D(uScene, q).rgb, texture2D(uFill, q).rgb, smoothstep(0.02, 0.3, max(m.r, m.g)));
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  vec2 cell = floor(q * PLATE * 0.5);
  float tw = sin(t * (1.3 + 2.5 * hash(cell)) + 6.2831 * hash(cell + 7.0));
  col *= 1.0 + smoothstep(0.55, 0.85, l) * uMotion * 0.3 * tw;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const ROCKS_FRAG = /* glsl */ `
${COMMON}
void main() {
  vec2 q = mirrorUv(vP);
  vec3 m = texture2D(uMaps, q).rgb;
  float a = m.g * insidePlate(vP, 0.035);
  if (a < 0.004) discard;
  vec3 col = texture2D(uScene, q).rgb;
  float t = uTime * uMotion;
  // crystals breathe, each island on its own phase
  float breathe = 0.5 + 0.5 * sin(t * 0.9 + q.x * 11.0 + q.y * 5.0);
  col *= 1.0 + m.b * uMotion * (0.05 + 0.22 * breathe);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

const STAGE_FRAG = /* glsl */ `
${COMMON}
uniform vec4 uDisc; // rune disc centre (uv), radii (uv)
void main() {
  vec2 q = mirrorUv(vP);
  vec3 m = texture2D(uMaps, q).rgb;
  float a = m.r * insidePlate(vP, 0.035);
  if (a < 0.004) discard;
  vec3 col = texture2D(uScene, q).rgb;
  float t = uTime * uMotion;
  vec2 d = (q - uDisc.xy) / uDisc.zw; // rune-disc ellipse units (rings at ~1.4 .. 4)
  float r = length(d);
  float ang = atan(d.y, d.x);
  float breathe = 0.5 + 0.5 * sin(t * 1.1);
  // light running round the rune rings, two arcs chasing each other
  float run = pow(0.5 + 0.5 * sin(ang * 2.0 - t * 0.8 + r * 0.35), 3.0) * smoothstep(0.9, 1.4, r) * (1.0 - smoothstep(4.2, 5.2, r));
  col *= 1.0 + m.b * uMotion * (0.05 + 0.12 * breathe + 0.35 * run);
  // the disc itself pulses teal-white
  float disc = 1.0 - smoothstep(0.75, 1.05, r);
  col += m.b * disc * uMotion * (0.04 + 0.1 * breathe) * vec3(0.45, 0.9, 1.0);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

export interface StageTextures {
  scene: Texture;
  maps: Texture;
  fill: Texture;
}

/**
 * Material of one layer, drawn without depth in the OPAQUE pass (custom blending, so three keeps
 * it there and blends it): order sky → rocks → stage, all before the 3D content.
 */
export function stageLayerMaterial(layer: StageLayer, tex: StageTextures, uniforms: StageUniforms): ShaderMaterial {
  const base = { ...uniforms, uScene: { value: tex.scene }, uMaps: { value: tex.maps } };
  const [w, h] = STAGE_PLATE_SIZE;
  const disc = new Vector4(STAGE_DISC.center[0] / w, 1 - STAGE_DISC.center[1] / h, STAGE_DISC.radii[0] / w, STAGE_DISC.radii[1] / h);
  return new ShaderMaterial({
    name: `pack-painted-${layer}`,
    vertexShader: VERT,
    fragmentShader: layer === 'sky' ? SKY_FRAG : layer === 'rocks' ? ROCKS_FRAG : STAGE_FRAG,
    uniforms: layer === 'sky' ? { ...base, uFill: { value: tex.fill } } : layer === 'stage' ? { ...base, uDisc: { value: disc } } : base,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}
