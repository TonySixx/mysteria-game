// Legendary aura (WP-ASSET-CARDBACKS): additive glow, flickering light tongues and orbiting
// sparkles around the card outline. Drawn on a quad slightly larger than the card, just behind
// its back face; the inside of the outline is black (additive = invisible).
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uStrength;
uniform vec2 uSize;           // quad size in world units
uniform sampler2D uNoise;

varying vec2 vUv;

const vec2 CARD = vec2(1.5, 2.1);
const float TAU = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float roundRectSd(vec2 p, vec2 halfSize, float r) {
  vec2 q = abs(p) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = (vUv - 0.5) * uSize;
  float sd = roundRectSd(p, CARD * 0.5, 0.09);
  float outside = smoothstep(-0.004, 0.012, sd);
  float t = uTime;

  // Perimeter coordinate (0..1 around the card) for tongues and sparkles.
  float a = atan(p.y, p.x) / TAU + 0.5;

  float halo = exp(-max(sd, 0.0) * 14.0);
  float n = texture2D(uNoise, vec2(a * 3.0, sd * 1.6 - t * 0.22)).b;
  float n2 = texture2D(uNoise, vec2(a * 7.0 + 0.31, sd * 2.4 - t * 0.37)).a;
  float tongues = smoothstep(0.45, 1.0, n * 0.65 + n2 * 0.5) * exp(-max(sd, 0.0) * 6.0);

  // Sparkles orbiting along the outline.
  float lane = sd * 9.0;
  vec2 g = vec2(a * 64.0 + t * 0.9, lane);
  vec2 cell = floor(g);
  float h = hash12(cell + 5.0);
  vec2 f = fract(g) - 0.5;
  float sp = step(0.72, h) * smoothstep(0.26, 0.0, length(f)) * (0.5 + 0.5 * sin(t * (2.0 + h * 4.0) + h * 40.0));
  sp *= step(0.0, sd) * exp(-sd * 3.0);

  vec3 col = uColor * (halo * 0.55 + tongues * 0.9) + mix(uColor, uColor2, h) * sp * 1.6;
  col += uColor2 * tongues * n2 * 0.35;
  gl_FragColor = vec4(col * outside * uStrength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
