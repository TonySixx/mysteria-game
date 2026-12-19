/**
 * Persistent token overlays (ARCHITECTURE §7: owned by WP-BOARD, shaders by WP-VFX-CORE).
 * The Divine Shield bubble; the frozen shell is the `pieces.frozenShell` model. The component
 * only touches `uniforms.uAmount` / `uTime` / `uHit`.
 */
import { Color, FrontSide, ShaderMaterial } from 'three';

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
    // Reference: a clear golden hex lattice with a bright rim; the art stays fully visible
    // through a fill of at most ~15 % (normal blending, so it never washes the art out).
    float lattice = edge * (0.6 + fres * 0.4);
    float a = clamp(lattice + fres * 0.85 + sweep * 0.06 + flash * 0.6, 0.0, 1.0);
    a = max(a, 0.15) * uAmount;
    vec3 col = mix(uColor, vec3(1.0, 0.97, 0.85), clamp(fres * 0.6 + flash, 0.0, 1.0));
    gl_FragColor = vec4(col, a);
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
    side: FrontSide,
    toneMapped: false,
  }) as OverlayMaterial;
}
