#define STRIP_RIBBON 0.0
#define STRIP_LIGHTNING 1.0
#define STRIP_HOLY 2.0
#define STRIP_ARCANE 3.0
#define STRIP_SHADOW 4.0

uniform float uMode;
uniform vec3 uColor;
uniform float uRampRow;
uniform float uAge;
uniform float uOpacity;
uniform float uRunes;       // 1 = draw rune glyphs along the strip
uniform float uRuneSpacing; // world units between glyphs
uniform float uWidth;
uniform float uSeed;
uniform sampler2D uRamps;
uniform sampler2D uNoise;
uniform sampler2D uAtlas;
uniform vec2 uAtlasGrid;

varying vec2 vUv;
varying float vT;

vec4 atlasCellS(float cell, vec2 local) {
  float col = mod(cell, uAtlasGrid.x);
  float row = floor(cell / uAtlasGrid.x);
  vec2 l = clamp(local, 0.0, 1.0);
  return texture2D(uAtlas, vec2((col + l.x) / uAtlasGrid.x, 1.0 - (row + 1.0 - l.y) / uAtlasGrid.y));
}

void main() {
  float v = vUv.y;
  float across = abs(v - 0.5) * 2.0; // 0 centre … 1 edge
  float tailFade = smoothstep(0.0, 0.35, vT);
  vec4 c = vec4(0.0);
  if (uMode < 0.5) {
    // Energy ribbon: bright rims, saturated body, optional runes riding on it.
    float n = texture2D(uNoise, vec2(vUv.x * 0.35 - uAge * 0.8, v * 0.5 + uSeed)).r;
    float edge = 1.0 - aaStep(0.92 + (n - 0.5) * 0.12, across);
    float rim = smoothstep(0.55, 0.85, across) * edge;
    float body = edge * (0.55 + 0.45 * toonBand(1.0 - across, 3.0));
    vec3 col = rampColor(uRamps, uRampRow, 0.45 + 0.35 * (1.0 - across)) * uColor * body;
    col += rampColor(uRamps, uRampRow, 0.9) * uColor * rim * 0.8;
    if (uRunes > 0.5) {
      float s = vUv.x / uRuneSpacing + uSeed * 3.0;
      float idx = floor(s);
      float glyph = 24.0 + mod(idx, 6.0);
      float aspect = uRuneSpacing / max(uWidth, 0.001);
      vec2 local = vec2((fract(s) - 0.5) * aspect * 1.15 + 0.5, (v - 0.5) * 1.15 + 0.5);
      vec4 g = atlasCellS(glyph, local);
      col = mix(col, vec3(1.0, 0.92, 1.0) * max(1.0, dot(uColor, vec3(0.333))), g.r * 0.9 * edge);
    }
    float a = edge * tailFade * uOpacity;
    c = vec4(col * a, a * 0.85);
  } else if (uMode < 1.5) {
    // Lightning: white core, coloured glow, flicker.
    float core = 1.0 - aaStep(0.18, across);
    float glowv = exp(-across * across * 5.0);
    float flick = 0.75 + 0.25 * step(0.5, fract(uAge * 23.0 + uSeed));
    vec3 col = vec3(1.0) * core + rampColor(uRamps, uRampRow, 0.6) * uColor * glowv * 0.9;
    c = vec4(col * flick * uOpacity * tailFade, (core * 0.8 + glowv * 0.25) * uOpacity * tailFade);
  } else if (uMode < 2.5) {
    // Holy beam: soft gold with streaks moving along.
    float streak = texture2D(uNoise, vec2(vUv.x * 0.25 - uAge * 2.5, v * 0.8 + uSeed)).r;
    float body = pow(1.0 - across, 1.5);
    float core = toonBand(pow(1.0 - across, 3.0), 3.0);
    vec3 col = rampColor(uRamps, uRampRow, 0.5 + 0.5 * core) * uColor * (body * (0.7 + 0.5 * streak) + core);
    c = vec4(col * uOpacity * tailFade, (body * 0.35 + core * 0.4) * uOpacity * tailFade);
  } else if (uMode < 3.5) {
    // Arcane beam: twisting bands and runes.
    float twist = sin(vUv.x * 4.0 - uAge * 12.0 + v * 6.0) * 0.5 + 0.5;
    float body = (1.0 - aaStep(0.85, across)) * (0.5 + 0.5 * twist);
    float core = 1.0 - aaStep(0.2, across);
    vec3 col = rampColor(uRamps, uRampRow, 0.4 + 0.5 * twist) * uColor * body + vec3(1.0) * core * 0.8;
    c = vec4(col * uOpacity * tailFade, (body * 0.6 + core * 0.3) * uOpacity * tailFade);
  } else {
    // Shadow tendril: dark smoky body (covers) with a magenta rim.
    float n = texture2D(uNoise, vec2(vUv.x * 0.5 - uAge * 1.5, v + uSeed)).r;
    float edgeN = 0.8 + (n - 0.5) * 0.5;
    float body = 1.0 - aaStep(edgeN, across);
    float rim = smoothstep(edgeN - 0.3, edgeN, across) * body;
    vec3 dark = rampColor(uRamps, 14.0, 0.15 + 0.3 * n);
    vec3 col = dark * body + rampColor(uRamps, uRampRow, 0.8) * uColor * rim * 1.2;
    float a = body * 0.85 * uOpacity * tailFade;
    c = vec4(col * a, a * (1.0 - rim));
  }
  if (c.a <= 0.0 && dot(c.rgb, vec3(1.0)) < 0.002) discard;
  gl_FragColor = c;
  // Linear → output space (sRGB on screen, linear into the HalfFloat composer).
  // Linear HDR → Arcane tone curve (screen, low tier) or untouched into the HalfFloat composer.
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
