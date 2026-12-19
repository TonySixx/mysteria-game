// Aim ribbon (style bible / battlefield reference): a broad translucent band in the side colour with
// a dark ink edge, a bright inner rim, rune glyphs scrolling toward the target and a hot leading
// head. Painted body <= 1 (readable over tokens), hot rim / runes / head bloom on medium and high.
uniform vec3 uColor;      // linear side colour (teal mine, magenta theirs, gold random)
uniform float uTime;
uniform float uHead;      // 0…1 drawn up to here
uniform float uTail;      // 0…1 faded up to here (the ribbon clears behind the shot)
uniform float uOpacity;
uniform float uWidth;
uniform float uLength;
uniform float uSeed;
uniform sampler2D uAtlas;
uniform vec2 uAtlasGrid;

varying vec2 vUv;
varying float vT;

vec3 paintA(vec3 c) { return c / max(max(max(c.r, c.g), c.b), 1.0); }

vec4 atlasCellA(float cell, vec2 local) {
  float col = mod(cell, uAtlasGrid.x);
  float row = floor(cell / uAtlasGrid.x);
  vec2 l = clamp(local, 0.0, 1.0);
  return texture2D(uAtlas, vec2((col + l.x) / uAtlasGrid.x, 1.0 - (row + 1.0 - l.y) / uAtlasGrid.y));
}

void main() {
  if (vT > uHead + 1e-4) discard;
  float across = abs(vUv.y - 0.5) * 2.0;
  float edge = 1.0 - aaStep(0.96, across);
  float ink = smoothstep(0.78, 0.9, across) * edge;
  float rim = smoothstep(0.55, 0.74, across) * (1.0 - smoothstep(0.78, 0.86, across));
  // Runes ride toward the target.
  float spacing = max(uWidth * 1.05, 0.05);
  float s = (vUv.x - uTime * 1.6) / spacing + uSeed * 3.0;
  float idx = floor(s);
  float glyph = 24.0 + mod(idx, 6.0);
  vec2 local = vec2((fract(s) - 0.5) * 1.25 + 0.5, (vUv.y - 0.5) * 1.6 + 0.5);
  float rune = atlasCellA(glyph, local).r * step(across, 0.7);
  // Leading head: the last stretch before uHead burns bright.
  float headD = (uHead - vT) * uLength;
  float head = (1.0 - smoothstep(0.0, 0.5, headD)) * step(uHead, 0.999);
  float tail = smoothstep(uTail, uTail + 0.18, vT) * smoothstep(0.0, 0.06, vT);
  vec3 body = paintA(uColor);
  vec3 inkCol = uColor * 0.18;
  vec3 col = mix(mix(body, vec3(1.0, 0.92, 1.0), rune * 0.75), inkCol, ink);
  float cover = (0.6 + rim * 0.25 + rune * 0.3) * (1.0 - ink) + ink * 0.9;
  cover *= edge * tail * uOpacity;
  float hot = (rim * 0.45 + rune * 0.9 + head * 1.4) * edge * tail * uOpacity;
  gl_FragColor = vec4(col * cover + uColor * hot, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
