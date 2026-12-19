/**
 * Persistent token overlays (ARCHITECTURE §7: owned by WP-BOARD, shaders by WP-VFX-CORE).
 * Local stand-ins until `createDivineShieldMaterial` / `createFrostShellMaterial` land in
 * `src/vfx/runtime`; the components only touch `uniforms.uAmount` / `uTime` / `uHit`, which is
 * the agreed surface, so the swap is a one-line import change.
 */
import { AdditiveBlending, Color, DoubleSide, ShaderMaterial } from 'three';

type U = { [key: string]: { value: unknown } };
export type OverlayMaterial = ShaderMaterial & { uniforms: U & { uAmount: { value: number }; uTime: { value: number }; uHit: { value: number } } };

const shieldVertex = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  varying vec2 vUv;
  varying float vY;
  void main() {
    vUv = uv;
    vY = position.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const shieldFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uAmount;
  uniform float uHit;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  varying vec2 vUv;
  varying float vY;

  float hexDist(vec2 p) {
    p = abs(p);
    return max(dot(p, normalize(vec2(1.0, 1.732))), p.x);
  }
  vec4 hexCoords(vec2 uv) {
    vec2 r = vec2(1.0, 1.732);
    vec2 h = r * 0.5;
    vec2 a = mod(uv, r) - h;
    vec2 b = mod(uv - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    return vec4(gv, uv - gv);
  }

  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.2);
    vec2 huv = vec2(vUv.x * 18.0, vUv.y * 9.0 + uTime * 0.25);
    vec4 hc = hexCoords(huv);
    float edge = smoothstep(0.42, 0.5, hexDist(hc.xy));
    float cellRand = fract(sin(dot(hc.zw, vec2(12.9898, 78.233))) * 43758.5453);
    float sweep = smoothstep(0.25, 0.0, abs(fract(vUv.y * 0.5 - uTime * 0.18) - 0.5));
    float flash = uHit * step(0.55, cellRand);
    float a = fres * 0.9 + edge * (0.28 + fres * 0.6) + sweep * 0.12 + flash * 0.8;
    a *= uAmount;
    vec3 col = mix(uColor, vec3(1.0, 0.98, 0.85), clamp(fres * 0.5 + flash, 0.0, 1.0));
    gl_FragColor = vec4(col * a, 1.0);
  }
`;

/** Golden hex-honeycomb fresnel bubble (Divine Shield). */
export function createShieldMaterial(): OverlayMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color('#FFC93C') }, uTime: { value: 0 }, uAmount: { value: 0 }, uHit: { value: 0 } },
    vertexShader: shieldVertex,
    fragmentShader: shieldFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    toneMapped: false,
  }) as OverlayMaterial;
}

const frostFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uAmount;
  uniform float uHit;
  varying vec3 vNormalV;
  varying vec3 vViewDir;
  varying vec2 vUv;
  varying float vY;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.6);
    float facet = abs(sin(vUv.x * 40.0 + vUv.y * 13.0) * sin(vUv.y * 31.0 - vUv.x * 7.0));
    float sparkle = step(0.985, fract(sin(dot(floor(vUv * 60.0), vec2(12.9, 78.2)) + floor(uTime * 3.0)) * 43758.5));
    float a = (0.22 + fres * 0.75 + facet * 0.18 + sparkle * 0.9) * uAmount;
    vec3 col = mix(uColor, vec3(1.0), fres * 0.6 + sparkle);
    gl_FragColor = vec4(col * a, a);
  }
`;

/** Frosted ice shell (Frozen): translucent, faceted, sparkling. Normal blending so it whitens the art. */
export function createFrostMaterial(): OverlayMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color('#9BE8FF') }, uTime: { value: 0 }, uAmount: { value: 0 }, uHit: { value: 0 } },
    vertexShader: shieldVertex,
    fragmentShader: frostFragment,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  }) as OverlayMaterial;
}
