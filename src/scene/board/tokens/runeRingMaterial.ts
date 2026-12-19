/**
 * Owner-coloured rune circle under every unit (reference: teal under mine, magenta under
 * theirs). Additive, polar-UV shader on one flat quad: two thin circles, a band of rune glyph
 * strokes that slowly turns, and a soft inner glow. `uIgnite` scales/brightens it in on summon
 * and collapses it on death; `uIntensity` dims it (invalid target) or boosts it (can attack).
 */
import { AdditiveBlending, Color, ShaderMaterial } from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uIgnite;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 91.345 + uSeed * 17.0) * 43758.5453); }

  float band(float r, float c, float w) {
    return smoothstep(w, 0.0, abs(r - c));
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p) / max(uIgnite, 0.001);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float spin = uTime * 0.12;
    // two crisp circles
    float rings = band(r, 0.965, 0.015) + band(r, 0.86, 0.012);
    // rune glyph band: 28 cells, each a short stroke pattern
    float cells = 28.0;
    float u = (a + spin) / 6.2831853 * cells;
    float cell = floor(u);
    float fu = fract(u);
    float h = hash(cell);
    float h2 = hash(cell + 31.0);
    float glyphR = smoothstep(0.865, 0.88, r) * smoothstep(0.95, 0.935, r);
    float stroke = step(0.18, fu) * step(fu, 0.82);
    float vert = smoothstep(0.09, 0.0, abs(fu - 0.5 - (h - 0.5) * 0.4));
    float hor = smoothstep(0.016, 0.0, abs(r - mix(0.885, 0.93, h2))) * stroke;
    float diag = smoothstep(0.08, 0.0, abs((fu - 0.5) - (r - 0.907) * 9.0 * (h > 0.5 ? 1.0 : -1.0))) * step(0.35, h2);
    float glyph = glyphR * max(max(vert * step(0.25, h), hor), diag) * 1.4;
    // small dots on the outer circle
    float dots = smoothstep(0.03, 0.0, length(vec2(fract(u * 0.5) - 0.5, (r - 0.985) * 9.0))) * 0.7;
    // faint inner glow and outer halo (the bloom pass widens whatever is left: keep them low)
    float fill = smoothstep(0.98, 0.35, r) * 0.05;
    float halo = smoothstep(1.0, 0.94, r) * smoothstep(0.86, 0.95, r) * 0.13;
    float pulse = 0.85 + 0.15 * sin(uTime * 2.0 + uSeed * 6.0);
    float v = (rings + glyph + dots + halo) * pulse + fill;
    float fade = smoothstep(1.0, 0.97, r);
    vec3 col = mix(uColor, vec3(1.0), clamp(rings * 0.35 + glyph * 0.25, 0.0, 0.55));
    // Two thin crisp lines with legible runes (battlefield.png): the peak stays just over 1 under bloom.
    gl_FragColor = vec4(col * min(v * uIntensity, 1.15) * fade, 1.0);
  }
`;

export interface RuneRingUniforms {
  [key: string]: { value: unknown };
  uColor: { value: Color };
  uTime: { value: number };
  uIntensity: { value: number };
  uIgnite: { value: number };
  uSeed: { value: number };
}

export type RuneRingMaterial = ShaderMaterial & { uniforms: RuneRingUniforms };

export function createRuneRingMaterial(color: string, seed: number): RuneRingMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uTime: { value: 0 },
      uIntensity: { value: 1 },
      uIgnite: { value: 1 },
      uSeed: { value: seed },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  }) as RuneRingMaterial;
}
