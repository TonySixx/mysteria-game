// Card-back surface (WP-ASSET-CARDBACKS). Features are compiled in by #define from the design's
// look (cardBackMaterial.ts): common = albedo only; rare = + glow pulse / twinkle, travelling wave,
// light sweep, gold glint; epic = + energy flow, parallax field, drifting motes; legendary = + foil
// and rim.
// Mask channels: R glow, G energy channels, B deep window, A gilding.
// Unlit painting (no scene lights); the paint stays <= 1, glowing parts are pushed to ~1.5-4 so the
// bloom pass (threshold >= 1) picks only them. Goes through the scene's one tone curve like
// everything else (renderer tone mapping on low, the post pass on medium/high).
uniform sampler2D uAlbedo;
uniform float uTime;
uniform vec3 uGlow;
uniform float uGlowLevel;
uniform float uCap;            // brightest channel of the final colour rolls off toward this
uniform vec2 uCenter;

#ifdef HAS_MASK
uniform sampler2D uMask;
#endif
#if defined(FLOW) || defined(FIELD) || defined(TWINKLE)
uniform sampler2D uNoise;
#endif
#ifdef PULSE
uniform vec3 uPulse;          // speed (Hz), amount, twinkle
#endif
#ifdef WAVE
uniform vec3 uWaveColor;
uniform vec4 uWave;           // speed, spacing, direction (+1 out / -1 in), strength
#endif
#ifdef SWEEP
uniform vec3 uSweepColor;
uniform vec4 uSweep;          // inner, outer, speed (rad/s), strength
#endif
#ifdef GLINT
uniform float uGlint;
#endif
#ifdef FLOW
uniform vec3 uFlowColor;
uniform vec3 uFlowColor2;
uniform vec3 uFlow;           // speed, scale, strength
#endif
#ifdef FIELD
uniform vec3 uField0;
uniform vec3 uField1;
uniform vec3 uField2;
uniform vec4 uField;          // depth, speed, scale, strength
uniform float uFieldStars;
#endif
#ifdef MOTES
uniform vec3 uMoteColor;
uniform vec4 uMotes;          // density, speed, size, windowOnly
uniform vec2 uMoteDir;
#endif
#ifdef FOIL
uniform vec2 uFoil;           // strength, spill
#endif
#ifdef RIM
uniform vec3 uRimColor;
uniform float uRim;
#endif

varying vec2 vUv;
varying float vPhase;
varying vec3 vViewPos;

const vec2 CARD = vec2(1.5, 2.1);
const float TAU = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// UV -> card space in card widths, origin at the card centre.
vec2 cardSpace(vec2 uv) {
  return (uv - 0.5) * CARD / CARD.x;
}

#ifdef MOTES
// One layer of drifting motes: one candidate per cell, ~half the cells lit, each twinkling.
float moteLayer(vec2 p, float t, float seed) {
  vec2 dir = normalize(uMoteDir);
  p = p * uMotes.x - dir * t * uMotes.y * uMotes.x;
  vec2 cell = floor(p);
  vec2 f = fract(p) - 0.5;
  float h = hash12(cell + seed);
  vec2 o = (hash22(cell + seed * 1.37) - 0.5) * 0.5;
  o += 0.1 * vec2(sin(t * 1.3 + h * 40.0), cos(t * 1.1 + h * 23.0));
  float d = length(f - o);
  float life = 0.5 + 0.5 * sin(t * (0.9 + h * 1.7) + h * 31.0);
  float lit = step(0.48, h);
  float size = uMotes.z * (0.6 + 0.8 * fract(h * 7.31));
  float core = smoothstep(size, size * 0.15, d);
  return lit * life * life * core;
}
#endif

#ifdef FIELD
// Living deep layer: a smooth density field (domain-warped clouds for nebula, rising
// tongues for flame). It never replaces the painting: it drifts light and shadow over it, tints
// the dark pockets with the design's deep colours and lets its densest wisps glow.
float fieldDensity(vec2 p, float t) {
  float s = uField.z;
  float sp = uField.y;
#if defined(FIELD_FLAME)
  vec2 q = p * vec2(1.6, 1.0) / s;
  vec2 w = texture2D(uNoise, q * 0.4 + vec2(0.0, -t * sp * 0.35)).rg - 0.5;
  float n1 = texture2D(uNoise, q * 0.7 + w * 0.5 + vec2(0.0, -t * sp)).b;
  float n2 = texture2D(uNoise, q * 1.2 + w * 0.3 + vec2(0.13, -t * sp * 1.7)).g;
  float heat = clamp(0.62 - p.y * 0.55, 0.0, 1.0);
  return smoothstep(0.3, 1.0, (n1 * 0.7 + n2 * 0.45) * (0.55 + heat));
#else
  vec2 q = p / s;
  vec2 w = texture2D(uNoise, q * 0.3 + t * sp * vec2(0.6, 0.35)).rg - 0.5;
  float n1 = texture2D(uNoise, q * 0.55 + w * 0.6 + t * sp * vec2(-0.25, 0.4)).b;
  float n2 = texture2D(uNoise, q * 0.9 - w * 0.4 + t * sp * vec2(0.5, -0.15)).g;
  return smoothstep(0.15, 0.95, n1 * 0.75 + n2 * 0.4);
#endif
}

float fieldStars(vec2 p, float t) {
  vec2 sp2 = p * 26.0;
  vec2 cell = floor(sp2);
  float h = hash12(cell + 7.0);
  vec2 o = hash22(cell + 3.0) - 0.5;
  float d = length(fract(sp2) - 0.5 - o * 0.7);
  float tw = 0.55 + 0.45 * sin(t * (1.5 + h * 3.0) + h * 50.0);
  return step(0.86, h) * smoothstep(0.09, 0.0, d) * tw;
}
#endif

#ifdef RIM
float roundRectSd(vec2 p, vec2 halfSize, float r) {
  vec2 q = abs(p) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
#endif

void main() {
  vec2 uv = vUv;
  float t = uTime + vPhase;

  // Tangent frame from screen derivatives (works for any mesh / orientation).
  vec3 dpx = dFdx(vViewPos);
  vec3 dpy = dFdy(vViewPos);
  vec3 N = normalize(cross(dpx, dpy));
  vec3 V = normalize(-vViewPos);
#if defined(FIELD) || defined(MOTES) || defined(FOIL)
  vec2 dux = dFdx(uv);
  vec2 duy = dFdy(uv);
  vec3 r1 = cross(dpy, N);
  vec3 r2 = cross(N, dpx);
  vec3 T = normalize(r1 * dux.x + r2 * duy.x + 1e-9);
  vec3 B = normalize(r1 * dux.y + r2 * duy.y + 1e-9);
  // View direction in tangent space: xy = how far we look across the card, z = facing.
  vec3 Vt = vec3(dot(V, T), dot(V, B), max(dot(V, N), 0.3));
  vec2 parallax = Vt.xy / Vt.z;
#endif

  vec3 base = texture2D(uAlbedo, uv).rgb;
  vec4 m = vec4(0.0);
#ifdef HAS_MASK
  m = texture2D(uMask, uv);
#endif

  vec3 col = base;
  vec3 emissive = vec3(0.0);

#ifdef FIELD
  {
    vec2 p = cardSpace(uv) - parallax * uField.x;
    float d = fieldDensity(p, t);
    float w = m.b * uField.w;
    float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
    float pocket = 1.0 - smoothstep(0.01, 0.3, lum);
    // Painted features (moon, crown, wisps) are left alone: only the darker sky breathes.
    float sky = 1.0 - smoothstep(0.25, 0.6, lum);
    // A faint, broad light-and-shadow drift (±12 % × strength) over the dark sky, the darkest
    // pockets lean toward the deep colours (never lighter than the paint), plus a few stars.
    col *= mix(1.0, 0.88 + 0.24 * d, w * sky);
    col = mix(col, min(mix(uField0, uField1, d), col * 1.6 + 0.01), w * pocket * 0.25);
    emissive += uField2 * fieldStars(p, t) * uFieldStars * m.b * sky * 1.8;
  }
#endif

#ifdef MOTES
  {
    vec2 p = cardSpace(uv);
    float mo = moteLayer(p - parallax * 0.05, t, 11.0);
    mo += 0.7 * moteLayer(p * 1.7 - parallax * 0.11, t * 0.8, 37.0);
    float where = mix(1.0, m.b, uMotes.w);
    emissive += uMoteColor * mo * where * 1.6;
  }
#endif

  // Sigil / painted glow (R).
  float glow = uGlowLevel;
#ifdef PULSE
  float beat = 0.5 + 0.5 * sin(t * uPulse.x * TAU);
  beat = beat * beat;
  glow *= (1.0 - uPulse.y) + uPulse.y * 2.0 * beat;
#ifdef TWINKLE
  // Neighbouring stars get different phases (smooth noise, so no seams inside a star).
  float phase = texture2D(uNoise, uv * vec2(2.3, 3.2)).a * TAU * 3.0;
  glow *= (1.0 - uPulse.z) + uPulse.z * (0.5 + 0.5 * sin(t * 2.6 + phase)) * 1.6;
#endif
#endif
  // The glow takes the painted hue where the paint is saturated (gems, coloured wisps) so a
  // warm design colour never bleaches a cool painted detail.
  vec3 hue = base / max(max(base.r, max(base.g, base.b)), 0.04);
  emissive += mix(uGlow, hue, 0.55) * m.r * glow;

#ifdef WAVE
  {
    float r = length((uv - uCenter) * CARD) / CARD.y;
    float ph = fract(r / uWave.y - uWave.z * t * uWave.x);
    float front = exp(-pow((ph - 0.12) * 9.0, 2.0)) + 0.35 * exp(-pow((ph - 0.12) * 3.0, 2.0));
    emissive += uWaveColor * front * (m.g + 0.35 * m.r) * uWave.w;
  }
#endif

#ifdef SWEEP
  {
    // A bright head with a fading tail circles the ring band, lighting its gilding and gems.
    vec2 d = (uv - uCenter) * CARD / CARD.x;
    float r = length(d);
    float a = atan(d.y, d.x);
    float behind = mod(t * uSweep.z - a, TAU);
    float trail = exp(-behind * 1.3) + 0.6 * exp(-(TAU - behind) * 25.0);
    float inBand = smoothstep(uSweep.x - 0.012, uSweep.x + 0.012, r) * (1.0 - smoothstep(uSweep.y - 0.012, uSweep.y + 0.012, r));
    emissive += uSweepColor * trail * inBand * (m.a * 0.85 + m.r * 0.8 + 0.06) * uSweep.w;
    // The comet head: a small bright spot riding the band, strongest on the gilding and gems.
    float ha = t * uSweep.z;
    vec2 head = vec2(cos(ha), sin(ha)) * (uSweep.x + uSweep.y) * 0.5;
    float hd = length(d - head);
    float onMetal = min(m.a * 0.8 + m.r + 0.15, 1.0);
    emissive += uSweepColor * exp(-hd * hd / 0.0012) * onMetal * min(uSweep.w * 0.47, 0.8);
  }
#endif

#ifdef FLOW
  {
#if defined(FLOW_RISE)
    vec2 q = cardSpace(uv) * uFlow.y;
    vec2 w = texture2D(uNoise, q * 0.3 + vec2(0.0, -t * uFlow.x * 0.4)).rg - 0.5;
    float n = texture2D(uNoise, vec2(q.x * 0.9, q.y * 0.45) + w * 0.35 + vec2(0.0, -t * uFlow.x)).a;
#else
    vec2 d = (uv - uCenter) * CARD;
    float a = atan(d.y, d.x) / TAU;
    float r = length(d);
    float k = max(1.0, floor(uFlow.y * 2.0 + 0.5));
    vec2 w = texture2D(uNoise, vec2(a * 2.0, r * 0.4 - t * uFlow.x * 0.25)).rg - 0.5;
    float n = texture2D(uNoise, vec2(a * k, r * uFlow.y * 0.35 - t * uFlow.x) + w * vec2(0.08, 0.3)).a;
#endif
    float streak = smoothstep(0.45, 0.95, n);
    vec3 fc = mix(uFlowColor, uFlowColor2, streak);
    emissive += fc * m.g * (0.1 + 1.5 * streak * streak) * uFlow.z;
  }
#endif

#ifdef GLINT
  {
    // A broad virtual key light from the upper left: the gilding flashes as the card tilts.
    // Both lights sit off-axis, so a card facing the camera squarely shows almost nothing and the
    // flash comes with the tilt. Metal reflects its own colour, so the gold never turns white.
    vec3 L = normalize(vec3(-0.45, 0.65, 0.62));
    float spec = pow(max(dot(N, normalize(L + V)), 0.0), 48.0);
    float sheen = pow(max(dot(N, normalize(vec3(0.75, -0.45, 0.5) + V)), 0.0), 24.0);
    vec3 metal = base / max(max(base.r, base.g), 0.05);
    emissive += metal * m.a * (spec * 2.4 + sheen * 0.7) * uGlint;
  }
#endif

#ifdef FOIL
  {
    float phase = dot(parallax, vec2(1.35, 0.95)) + uv.x * 0.85 + uv.y * 1.25 + t * 0.03;
    vec3 rainbow = 0.5 + 0.5 * cos(TAU * (phase + vec3(0.0, 0.33, 0.67)));
    float sweep = 0.5 + 0.5 * cos(TAU * (uv.x * 0.55 - uv.y * 0.75 + parallax.x * 0.9 + parallax.y * 0.6 + t * 0.045));
    sweep = pow(sweep, 8.0);
    float fm = (m.a + uFoil.y * (1.0 - m.a)) * uFoil.x;
    // A travelling holographic band. Gilding and saturated paint (gems) keep their own hue: the
    // band brightens them in their colour with only a faint iridescent shift; the rainbow itself
    // shows on dark, unsaturated paint (the spill), so the gold never turns pink or cream.
    float mx = max(base.r, max(base.g, base.b));
    float sat = (mx - min(base.r, min(base.g, base.b))) / max(mx, 1e-3);
    float keep = max(m.a, smoothstep(0.35, 0.75, sat));
    vec3 own = base / max(mx, 0.05);
    vec3 band = rainbow * 0.85 * sweep + vec3(1.0, 0.95, 0.8) * sweep * sweep * 0.45;
    vec3 onHue = own * dot(band, vec3(0.3333)) * 1.4 + (rainbow - 0.5) * 0.1 * sweep * own;
    col = mix(col, col * (0.85 + 0.4 * rainbow), fm * (0.06 + 0.45 * sweep) * (1.0 - keep));
    emissive += mix(band, onHue, keep) * fm;
  }
#endif

#ifdef RIM
  {
    float sd = roundRectSd((uv - 0.5) * CARD, CARD * 0.5, 0.09);
    float rim = exp(sd * 55.0);
    float breathe = 0.8 + 0.2 * sin(t * 1.6);
    emissive += uRimColor * rim * uRim * breathe;
  }
#endif

  // Hue-preserving soft cap: above 1 the brightest channel rolls off toward uCap with the
  // channel ratios kept, so a saturated glow (teal sigil, gold flash) stays its colour through the
  // tone curve instead of clipping channel by channel toward white.
  vec3 outCol = col + emissive;
  float peak = max(outCol.r, max(outCol.g, outCol.b));
  if (peak > 1.0) {
    float over = peak - 1.0;
    float span = max(uCap - 1.0, 1e-3);
    outCol *= (1.0 + over / (1.0 + over / span)) / peak;
  }
  gl_FragColor = vec4(outCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
