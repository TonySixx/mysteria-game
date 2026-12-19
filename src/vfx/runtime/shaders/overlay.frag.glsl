// Persistent token overlays. One shader, one look per material (`OVERLAY_KIND` define):
// 0 divine shield, 1 frost shell, 2 stealth veil, 3 silence seal, 4 aura (buff / debuff tints).
// Uniforms (the board's surface): uAmount 0…1 grow / collapse and 1…2 pop, uTime seconds,
// uHit 0…1 hit ripple (set to 1, let it decay), uColor main colour (linear).
// Output: premultiplied colour + cover, painted bodies <= 1 with small hot parts (bloom on
// medium / high), closed with the tone-mapping and colour-space chunks (scene/materials README).
uniform float uAmount;
uniform float uTime;
uniform float uHit;
uniform vec3 uColor;
uniform float uDir;       // aura: +1 rising (buff), −1 sinking (debuff)

varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec2 vUv;
varying float vH;
varying vec3 vObj;

vec3 paint(vec3 c) { return c / max(max(max(c.r, c.g), c.b), 1.0); }

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = vfxHash(i);
  float b = vfxHash(i + vec2(1.0, 0.0));
  float c = vfxHash(i + vec2(0.0, 1.0));
  float d = vfxHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Hex grid: x,y = position in the cell, z,w = cell id.
vec4 hexCell(vec2 uv) {
  vec2 r = vec2(1.0, 1.732);
  vec2 h = r * 0.5;
  vec2 a = mod(uv, r) - h;
  vec2 b = mod(uv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  return vec4(gv, uv - gv);
}
float hexEdge(vec2 p) {
  p = abs(p);
  return max(dot(p, vec2(0.5, 0.866)), p.x);
}

// Voronoi edge distance (ice cracks).
float cracks(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(vfxHash(i + g), vfxHash(i + g + 17.3));
      float d = length(g + o - f);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) d2 = d;
    }
  }
  return d2 - d1;
}

float grow(float amount, float h, float soft) {
  // Rises from the base: the front sits at `amount` (a little past 1 so the top fills).
  return smoothstep(h - soft, h, amount * (1.0 + soft));
}

vec4 divineShield(float fres, float pop) {
  float a = clamp(uAmount, 0.0, 1.0);
  // Cells from the dome's top-down projection (no pinching at the pole), lifted with height.
  vec2 huv = vObj.xz * 5.2 + vec2(0.0, vObj.y * 2.4);
  vec4 hc = hexCell(huv);
  float edgeD = hexEdge(hc.xy);
  float edge = smoothstep(0.40, 0.48, edgeD);
  float cellR = vfxHash(hc.zw);
  // Slow shimmer moving up, a bright front while it grows.
  float sweep = smoothstep(0.2, 0.0, abs(fract(vH * 0.8 - uTime * 0.22) - 0.5));
  float front = a < 0.999 ? smoothstep(0.12, 0.0, abs(vH - a)) : 0.0;
  // Hit: a ring of light runs down from the top, cells flare.
  float hitFront = 1.0 - uHit;
  float ripple = uHit * smoothstep(0.14, 0.0, abs(vH - hitFront)) + uHit * step(0.7, cellR) * 0.5;
  // Pop: cells break away in random order, the edges flare white-gold first.
  float broken = step(cellR, pop * 1.3 - 0.15);
  float mask = grow(a, vH, 0.08) * (1.0 - broken) * (1.0 - smoothstep(0.7, 1.0, pop));
  float cover = (fres * 0.55 + edge * (0.2 + fres * 0.35) + sweep * 0.06 + 0.04) * mask;
  float hot = (edge * fres * 0.5 + front * 0.6 + ripple * 0.8 + pop * edge * 1.5) * mask;
  vec3 tint = mix(uColor, vec3(1.0, 0.96, 0.82), clamp(fres * 0.45 + ripple, 0.0, 1.0));
  return vec4(paint(tint) * cover + uColor * hot * 1.6, cover);
}

vec4 frostShell(float fres, float pop) {
  float a = clamp(uAmount, 0.0, 1.0);
  vec2 p = vObj.xz * 2.6 + vec2(vObj.y * 1.7, -vObj.y * 1.1);
  float crack = cracks(p * 1.6);
  float line = 1.0 - smoothstep(0.02, 0.07, crack);
  float facet = toonBand(noise2(p * 2.2 + 3.1), 3.0);
  float sparkle = step(0.992, vfxHash(floor(vUv * 70.0) + floor(uTime * 4.0)));
  // Frost creeps up with a ragged front.
  float rag = noise2(vec2(vUv.x * 18.0, 0.0)) * 0.18;
  float mask = smoothstep(vH - 0.06, vH, a * 1.12 - rag);
  // Pop (shatter / thaw): the cracks open bright, then the ice falls away cell by cell.
  float cell = vfxHash(floor(p * 1.6));
  float gone = step(cell, pop * 1.4 - 0.2);
  mask *= (1.0 - gone) * (1.0 - smoothstep(0.75, 1.0, pop));
  float cover = (0.3 + fres * 0.35 + facet * 0.12 + line * 0.25) * mask;
  float hot = (line * (0.25 + pop * 2.0) + sparkle * 0.9 + uHit * line * 1.2 + fres * 0.15) * mask;
  vec3 body = mix(uColor, vec3(0.92, 0.98, 1.0), facet * 0.5 + fres * 0.4);
  return vec4(paint(body) * cover + uColor * hot, cover);
}

vec4 stealthVeil(float fres, float pop) {
  float a = clamp(uAmount, 0.0, 1.0) * (1.0 - pop);
  vec2 p = vec2(vUv.x * 6.0, vH * 3.0);
  float n = noise2(p + vec2(uTime * 0.25, -uTime * 0.4));
  float n2 = noise2(p * 2.3 - vec2(uTime * 0.5, uTime * 0.2));
  float smoke = smoothstep(0.35, 0.75, n * 0.65 + n2 * 0.45);
  // Shimmer bands that slide over it (light bending around the hidden unit).
  float shimmer = smoothstep(0.85, 1.0, sin((vH * 9.0 - uTime * 1.6) + n * 4.0) * 0.5 + 0.5);
  float dissolve = smoothstep(a * 1.1 - 0.1, a * 1.1, n2);
  float cover = (smoothstep(0.05, 0.3, a) * (0.18 + smoke * 0.32) + fres * 0.25) * (1.0 - dissolve);
  float hot = (shimmer * 0.25 + fres * (0.2 + uHit * 0.5)) * (1.0 - dissolve) * a;
  vec3 dark = mix(vec3(0.05, 0.03, 0.1), uColor * 0.5, fres);
  return vec4(dark * cover + uColor * hot, cover);
}

vec4 silenceSeal(float pop) {
  // A seal stamped onto the token face: rune ring + barred circle. Object xz in token units.
  vec2 q = vObj.xz / 0.8;
  float r = length(q);
  float a = clamp(uAmount, 0.0, 1.0);
  // Stamp in: lands from larger with a flash; pop: cracks and fades.
  float s = mix(1.35, 1.0, smoothstep(0.0, 0.7, a));
  q /= s;
  r = length(q);
  float ring = smoothstep(0.06, 0.0, abs(r - 0.86)) + smoothstep(0.035, 0.0, abs(r - 0.72)) * 0.7;
  float ang = atan(q.y, q.x);
  float runes = step(0.72, r) * step(r, 0.86) * step(0.55, fract(ang * 24.0 / VFX_TAU + vfxHash(vec2(floor(ang * 24.0 / VFX_TAU), 3.0)) * 0.3)) * 0.6;
  vec2 d = vec2(q.x + q.y, q.x - q.y) * 0.7071;
  float bar = smoothstep(0.07, 0.0, abs(d.y)) * step(abs(d.x), 0.7);
  float shape = clamp(ring + runes + bar, 0.0, 1.0);
  float crackN = noise2(q * 7.0);
  float alive = smoothstep(0.0, 0.25, a) * (1.0 - step(crackN, pop * 1.2 - 0.1)) * (1.0 - smoothstep(0.7, 1.0, pop));
  float cover = shape * 0.8 * alive;
  float hot = shape * (0.35 + (1.0 - smoothstep(0.5, 1.0, a)) * 1.2 + uHit * 0.8 + pop * 1.5) * alive;
  float window = 1.0 - smoothstep(0.92, 1.0, r);
  return vec4((paint(uColor) * cover + uColor * hot) * window, cover * window);
}

vec4 aura(float fres, float pop) {
  float a = clamp(uAmount, 0.0, 1.0) * (1.0 - pop);
  float dir = uDir >= 0.0 ? 1.0 : -1.0;
  // Rising (buff) or sinking (debuff) streaks around the token.
  float ang = vUv.x;
  float flow = vH - dir * uTime * 0.6;
  float streak = smoothstep(0.55, 0.95, noise2(vec2(ang * 22.0, flow * 3.0)));
  float bands = smoothstep(0.75, 1.0, sin(flow * 14.0) * 0.5 + 0.5) * 0.35;
  // Brightest at the base (buff) or the top (debuff), gone at the other end.
  float grad = dir > 0.0 ? 1.0 - vH : vH;
  float fall = grad * grad * (1.0 - smoothstep(0.0, 0.08, dir > 0.0 ? vH - 0.92 : 0.08 - vH));
  float cover = (0.08 + streak * 0.22 + bands * 0.3) * fall * a;
  float hot = (streak * 0.5 + uHit * 0.6) * fall * a;
  return vec4(paint(uColor) * cover + uColor * hot, cover);
}

void main() {
  float fres = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir))), 2.0);
  float pop = clamp(uAmount - 1.0, 0.0, 1.0);
  vec4 c;
  #if OVERLAY_KIND == 0
  c = divineShield(fres, pop);
  #elif OVERLAY_KIND == 1
  c = frostShell(fres, pop);
  #elif OVERLAY_KIND == 2
  c = stealthVeil(fres, pop);
  #elif OVERLAY_KIND == 3
  c = silenceSeal(pop);
  #else
  c = aura(fres, pop);
  #endif
  if (c.a <= 0.001 && dot(c.rgb, vec3(1.0)) < 0.002) discard;
  gl_FragColor = c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
