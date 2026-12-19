// Legendary aura (WP-ASSET-CARDBACKS): additive glow, slow light tongues and a few orbiting
// sparkles around the card outline. Drawn on a quad slightly larger than the card, just behind
// its back face; inside the outline it is black (additive = invisible) and it fades to zero well
// before the quad's edge, so the quad itself never shows.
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
  float margin = (uSize.x - CARD.x) * 0.5;
  float sd = roundRectSd(p, CARD * 0.5, 0.09);
  float outside = smoothstep(-0.002, 0.01, sd);
  float fade = 1.0 - smoothstep(margin * 0.55, margin * 0.95, sd);
  float t = uTime;

  // Perimeter coordinate 0..1 (integer multiples keep the periodic noise seamless).
  float a = atan(p.y, p.x) / TAU + 0.5;

  // Light tongues: the glow's reach breathes along the outline and slowly crawls around it.
  // Kept thin and dim: additive light in linear space shows a lot after the sRGB encode, and
  // the rim's own emissive (> 1) already blooms on medium/high.
  float n = texture2D(uNoise, vec2(a * 4.0 + t * 0.015, 0.21 + t * 0.03)).b;
  float n2 = texture2D(uNoise, vec2(a * 5.0 - t * 0.025, 0.63 + t * 0.045)).b;
  float tongue = smoothstep(0.45, 0.95, n * 0.6 + n2 * 0.5);
  float reach = 0.018 + 0.05 * tongue;
  float d = max(sd, 0.0);
  float halo = exp(-d / reach);
  float rim = exp(-d * 90.0);

  // Sparkles orbiting along the outline in two lanes (opposite directions). Square cells: 160
  // around the outline (≈ 0.045 world units each at the card's mean radius) × 0.045 outward.
  float lane = floor(d / 0.045);
  vec2 g = vec2(a * 160.0 + t * 1.8 * (lane > 0.5 ? -1.0 : 1.0), d / 0.045);
  vec2 cell = floor(g);
  float h = hash12(cell + 5.0);
  vec2 f = fract(g) - 0.5;
  float tw = 0.5 + 0.5 * sin(t * (2.0 + h * 3.0) + h * 40.0);
  float sp = step(0.93, h) * step(cell.y, 2.0) * smoothstep(0.3, 0.0, length(f)) * tw * tw;

  vec3 tint = mix(uColor, uColor2, smoothstep(0.5, 1.0, n2));
  vec3 col = tint * (halo * 0.35 + rim * 0.6) + mix(vec3(1.0, 0.95, 0.8), uColor2, h) * sp * 2.2;
  gl_FragColor = vec4(col * outside * fade * uStrength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
