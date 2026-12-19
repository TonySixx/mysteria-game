// Uber shader of the pooled effect quads. One program, mode chosen per quad (uniform branch).
// All modes output premultiplied colour: alpha 0 = additive light, alpha > 0 = covering paint.
#define MODE_GLOW 0.0
#define MODE_STARBURST 1.0
#define MODE_CROSS 2.0
#define MODE_RING 3.0
#define MODE_SHOCKWAVE 4.0
#define MODE_SIGIL 5.0
#define MODE_SCORCH 6.0
#define MODE_FROST 7.0
#define MODE_CRACK 8.0
#define MODE_HOLYGLYPH 9.0
#define MODE_LIGHTPOOL 10.0
#define MODE_GODRAYS 11.0
#define MODE_ORB 12.0
#define MODE_SPRITE 13.0
#define MODE_COLUMN 14.0

uniform float uMode;
uniform float uP;         // progress 0…1
uniform float uAge;       // seconds since start (scaled game time)
uniform vec3 uColor;      // main colour (linear, × intensity)
uniform vec3 uColor2;     // secondary colour
uniform float uRampRow;   // toon ramp row
uniform float uSeed;
uniform vec4 uParams;     // per-mode parameters
uniform float uOpacity;
uniform sampler2D uRamps;
uniform sampler2D uNoise;
uniform sampler2D uAtlas;
uniform vec2 uAtlasGrid;
uniform float uCell;
uniform vec2 uSize;
uniform float uCameraBias;
uniform float uFloorY;    // < -50: plain depth (ground decals)
uniform mat4 projectionMatrix;
varying vec3 vView;

varying vec2 vP;
varying vec2 vScreenDir;

vec4 noiseAt(vec2 uv) { return texture2D(uNoise, uv); }

vec4 atlasCell(float cell, vec2 local) {
  float col = mod(cell, uAtlasGrid.x);
  float row = floor(cell / uAtlasGrid.x);
  vec2 l = clamp(local, 0.0, 1.0);
  return texture2D(uAtlas, vec2((col + l.x) / uAtlasGrid.x, 1.0 - (row + 1.0 - l.y) / uAtlasGrid.y));
}

float easeOut(float x) { return 1.0 - (1.0 - x) * (1.0 - x); }

// Effects sit on PALE stone: pure additive light washes out to white there. Bodies are painted
// (premultiplied colour with alpha, hue kept, <= 1) and only hot cores add light on top.
vec3 paint(vec3 c) { return c / max(max(max(c.r, c.g), c.b), 1.0); }

// Readability (bounded light): a layer covers `cover` of the pixel with its hue painted at <= 1
// (overlaps converge to the colour instead of summing to white) and adds only `hot` light on
// top. Hot light decays within a few frames of the layer's start (`hotEnv`).
vec4 bounded(vec3 c, float cover, float hot) {
  return vec4(paint(c) * cover + c * hot, cover);
}
float hotEnv() { return exp(-uAge * 14.0); }

// ---------------------------------------------------------------- flashes
vec4 glow(vec2 p) {
  float r = length(p);
  float fall = exp(-r * r * 4.2) * (1.0 - smoothstep(0.7, 1.0, r));
  float k = uParams.x > 0.5 ? (1.0 - uP) : (1.0 - uP) * (1.0 - uP);
  // Two fixed ramp samples blended smoothly (the ramp itself is stepped: no rings in soft glows).
  vec3 col = mix(rampColor(uRamps, uRampRow, 0.55), rampColor(uRamps, uRampRow, 0.97), smoothstep(0.35, 1.0, fall)) * uColor;
  float core = fall * fall * fall;
  return bounded(col, fall * k * 0.5, core * k * 0.3 * hotEnv());
}

vec4 starburst(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float spikes = 13.0;
  float sector = (a / VFX_TAU + 0.5) * spikes + uSeed * 7.0;
  float idx = floor(sector);
  float f = fract(sector);
  float h0 = vfxHash(vec2(idx, uSeed));
  float h1 = vfxHash(vec2(mod(idx + 1.0, spikes) + 0.0, uSeed));
  // Star polygon: tips at sector centres, valleys between.
  float tip = mix(0.62, 1.0, h0);
  float valley = 0.36;
  float edge = mix(valley, tip, 1.0 - abs(f * 2.0 - 1.0));
  edge = mix(edge, mix(valley, mix(0.62, 1.0, h1), 0.0), 0.0);
  float grow = easeOut(clamp(uP / 0.22, 0.0, 1.0));
  float scale = mix(0.35, 1.0, grow) * (1.0 + 0.08 * uP);
  float rr = r / scale;
  float inside = 1.0 - aaStep(edge, rr);
  // Hollow out from the centre after the pop (comic burst that "rings" outward).
  float hole = smoothstep(0.35, 1.0, uP) * 0.95;
  float holeMask = aaStep(hole * edge, rr);
  float heat = clamp(1.0 - rr / edge, 0.0, 1.0);
  float hb = toonBand(heat * 0.85 + 0.15, 4.0);
  vec3 col = rampColor(uRamps, uRampRow, hb) * uColor;
  float fill = inside * holeMask;
  // Thin speed rays beyond the star.
  float rays = 23.0;
  float rs = (a / VFX_TAU + 0.5) * rays + uSeed * 3.0;
  float rh = vfxHash(vec2(floor(rs), uSeed + 4.0));
  float rf = abs(fract(rs) - 0.5) * 2.0;
  float rayLen = mix(0.7, 1.0, rh) * scale;
  float rayW = 0.13 * (1.0 - r / max(rayLen, 0.001));
  float ray = (1.0 - aaStep(rayW, rf)) * step(0.32 * scale, r) * (1.0 - aaStep(rayLen, r)) * step(0.35, rh);
  float fade = 1.0 - smoothstep(0.55, 1.0, uP);
  vec3 rayCol = rampColor(uRamps, uRampRow, 0.82) * uColor;
  // Comic ink rim just inside the star edge.
  float rim = smoothstep(edge - 0.09, edge - 0.03, rr) * fill;
  vec3 ink = rampColor(uRamps, uRampRow, 0.18) * 0.55;
  // Painted body (<= 1) with the dark ink rim; only the centre adds light, for a few frames.
  vec3 body = mix(paint(col), ink, rim * 0.85);
  float hot = smoothstep(0.55, 0.95, heat) * fill * 0.45 * hotEnv();
  vec3 outCol = body * fill + col * hot + paint(rayCol) * ray * (1.0 - fill) * 0.8;
  float alpha = (fill * 0.95 + ray * (1.0 - fill) * 0.5) * fade;
  return vec4(outCol * fade, alpha);
}

vec4 crossFlare(vec2 p) {
  float r = length(p);
  float k = 1.0 - uP;
  float thin = exp(-abs(p.y) * 40.0) * (1.0 - smoothstep(0.0, 1.0, abs(p.x))) + exp(-abs(p.x) * 40.0) * (1.0 - smoothstep(0.0, 1.0, abs(p.y)));
  vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.7071;
  float diag = (exp(-abs(q.y) * 55.0) * (1.0 - smoothstep(0.0, 0.6, abs(q.x))) + exp(-abs(q.x) * 55.0) * (1.0 - smoothstep(0.0, 0.6, abs(q.y)))) * 0.6;
  float core = toonBand(exp(-r * r * 14.0), 3.0);
  float v = clamp(thin + diag, 0.0, 1.2);
  vec3 col = rampColor(uRamps, uRampRow, 0.7) * uColor;
  vec4 c = bounded(mix(col, vec3(1.0), 0.5), (core * 0.85 + v * 0.35) * k, v * k * 0.35 * hotEnv());
  return c * k;
}

vec4 ringFlash(vec2 p) {
  float r = length(p);
  float rad = mix(0.15, 0.95, easeOut(uP));
  float w = mix(0.09, 0.02, uP);
  float band = 1.0 - aaStep(w, abs(r - rad));
  // A thin bright ring with a faint trailing edge (no filled disc).
  float inner = smoothstep(rad - w * 3.0, rad, r) * (1.0 - step(rad, r)) * 0.2;
  vec3 col = rampColor(uRamps, uRampRow, 0.85) * uColor;
  float k = 1.0 - uP;
  return bounded(col, (band * 0.75 + inner * 0.15) * k, band * k * 0.3 * hotEnv());
}

// Comic ray fan / speed lines: N tapered rays with a dark ink edge shoot out from the centre, the
// tails retract after them. uParams.y = ray count (default 14). Painted (alpha-blended) like the
// starburst, with only a small hot root for a few frames.
vec4 rayFan(vec2 p) {
  float n = uParams.y > 0.5 ? uParams.y : 14.0;
  float r = length(p);
  float a = atan(p.y, p.x) + uP * 0.22;
  float sector = a / VFX_TAU * n;
  float id = floor(sector + 0.5);
  float local = sector - id;
  float rnd = vfxHash(vec2(mod(id, n), uSeed * 7.0 + 1.3));
  float len = mix(0.6, 1.0, rnd);
  float shoot = easeOut(clamp(uP / 0.3, 0.0, 1.0));
  float rout = len * mix(0.3, 0.98, shoot);
  float rin = mix(0.14, len * 0.9, smoothstep(0.3, 1.0, uP));
  float along = clamp((r - rin) / max(rout - rin, 1e-3), 0.0, 1.0);
  float halfW = mix(0.3, 0.02, along) * mix(0.65, 1.0, rnd);
  float d = abs(local) - halfW;
  float aa = fwidth(local) * 1.2 + 1e-4;
  float inside = step(rin, r) * (1.0 - smoothstep(rout - 0.02, rout, r));
  float body = (1.0 - smoothstep(-aa, aa, d)) * inside;
  float edge = smoothstep(-0.07 - aa, -0.03, d) * body;
  vec3 col = rampColor(uRamps, uRampRow, mix(0.95, 0.55, along)) * uColor;
  vec3 ink = rampColor(uRamps, uRampRow, 0.18) * 0.5;
  vec3 c = mix(paint(col), ink, edge * 0.85);
  float hot = body * (1.0 - along) * 0.35 * hotEnv();
  float fade = 1.0 - smoothstep(0.65, 1.0, uP);
  return vec4((c * body + col * hot) * fade, body * fade);
}

// ---------------------------------------------------------------- ground rings and decals
vec4 shockwave(vec2 p) {
  float r = length(p);
  float rad = mix(0.12, 1.0, easeOut(uP));
  float thick = uParams.x * mix(1.0, 0.45, uP);
  float d = rad - r; // > 0 inside the front
  float front = (1.0 - aaStep(0.0, -d)) * (1.0 - smoothstep(0.0, thick, d));
  float n = noiseAt(p * 0.9 + vec2(uSeed, uAge * 0.15)).g;
  float breakup = smoothstep(uP * 0.85, uP * 0.85 + 0.18, n + 0.25);
  float heat = toonBand(clamp(1.0 - d / max(thick, 0.001), 0.0, 1.0), 3.0);
  vec3 col = rampColor(uRamps, uRampRow, 0.25 + heat * 0.75) * uColor;
  float k = pow(1.0 - uP, 1.3);
  float glowDisc = (1.0 - smoothstep(0.0, rad, r)) * 0.1 * (1.0 - smoothstep(0.0, 0.25, uP));
  float body = front * breakup;
  return bounded(col, (body * 0.7 + glowDisc) * k, body * k * 0.2 * hotEnv());
}

vec4 runeBand(vec2 p, float r, float r0, float r1, float count, float spin) {
  float a = atan(p.y, p.x) + spin;
  float s = (a / VFX_TAU + 0.5) * count;
  float idx = floor(s);
  float f = fract(s);
  float v = (r - r0) / (r1 - r0);
  if (v < 0.0 || v > 1.0) return vec4(0.0);
  float glyph = 24.0 + mod(idx + floor(uSeed * 5.0), 6.0);
  vec2 local = vec2(f, v);
  // Squash the glyph cell to a square-ish shape along the arc.
  float arcLen = (r0 + r1) * 0.5 * VFX_TAU / count;
  float h = r1 - r0;
  float aspect = arcLen / h;
  local.x = (local.x - 0.5) * aspect + 0.5;
  vec4 t = atlasCell(glyph, local);
  return t;
}

vec4 sigil(vec2 p) {
  float r = length(p);
  float age = uAge;
  float ign = easeOut(clamp(uP / 0.16, 0.0, 1.0));
  float scaleIn = mix(0.55, 1.0, ign) + 0.06 * sin(clamp(uP / 0.16, 0.0, 1.0) * VFX_PI);
  r /= scaleIn;
  p /= scaleIn;
  float spin = age * uParams.x * VFX_TAU;
  float lines = 0.0;
  float w = 0.018;
  lines += 1.0 - aaStep(w, abs(r - 0.94));
  lines += (1.0 - aaStep(w * 0.7, abs(r - 0.86))) * 0.9;
  lines += (1.0 - aaStep(w * 0.7, abs(r - 0.58)));
  // Ticks between the outer rings.
  float ta = atan(p.y, p.x) - spin * 0.5;
  float tick = abs(fract(ta / VFX_TAU * 48.0) - 0.5) * 2.0;
  lines += step(0.865, r) * step(r, 0.935) * (1.0 - aaStep(0.18, tick)) * 0.8;
  vec4 runes = runeBand(p, r, 0.62, 0.84, 11.0, -spin);
  float glyphs = runes.r;
  float style = uParams.y;
  float inner = 0.0;
  float ia = atan(p.y, p.x) + spin * 0.6;
  if (style < 0.5) {
    // Hexagram: two triangles.
    for (int k = 0; k < 2; k++) {
      float off = float(k) * VFX_PI / 3.0;
      for (int e = 0; e < 3; e++) {
        float ang = ia + off + float(e) * VFX_TAU / 3.0;
        float d = abs(r * cos(ang) - 0.29);
        inner = max(inner, (1.0 - aaStep(w * 0.8, d)) * step(r, 0.58));
      }
    }
  } else if (style < 1.5) {
    // Holy sun: 12 rays.
    float rs = abs(fract(ia / VFX_TAU * 12.0) - 0.5) * 2.0;
    inner = (1.0 - aaStep(0.12 * (1.0 - r / 0.56), rs)) * step(0.16, r) * step(r, 0.56);
    inner = max(inner, 1.0 - aaStep(w, abs(r - 0.14)));
  } else if (style < 2.5) {
    // Honeycomb.
    vec2 q = p * 6.0;
    vec2 g = vec2(q.x + q.y * 0.57735, q.y * 1.1547);
    vec2 fl = floor(g);
    vec2 fr = fract(g);
    float hexd = min(min(fr.x, fr.y), min(1.0 - fr.x, 1.0 - fr.y));
    inner = (1.0 - aaStep(0.06, hexd)) * step(r, 0.56) * 0.8;
  } else {
    // Pentagram.
    for (int e = 0; e < 5; e++) {
      float ang = ia + float(e) * VFX_TAU / 5.0;
      float d = abs(r * cos(ang) - 0.17);
      inner = max(inner, (1.0 - aaStep(w * 0.8, d)) * step(r, 0.56));
    }
  }
  float shape = clamp(lines + glyphs + inner, 0.0, 1.0);
  float core = exp(-r * r * 10.0) * 0.35;
  // Dissolve over the last third with a hot edge.
  float n = noiseAt(p * 0.7 + uSeed).r;
  float dis = smoothstep(0.66, 1.0, uP);
  float alive = aaStep(dis, n * 0.95 + 0.05);
  float edgeHot = (1.0 - smoothstep(0.0, 0.12, n - dis)) * step(0.001, dis);
  float flicker = 0.9 + 0.1 * sin(age * 31.0 + uSeed * 10.0);
  vec3 pc = paint(uColor);
  vec3 col = mix(pc, vec3(1.0), 0.3 * runes.g + 0.35 * edgeHot) * flicker;
  float k = ign * (1.0 - step(1.0, r));
  float ink = shape * alive;
  // Painted lines and glyphs, a light bloom of the raw (HDR) colour on top.
  vec3 outCol = col * ink + uColor * ink * 0.35 + uColor * edgeHot * shape + uColor * core * (1.0 - uP);
  // Tinted disc so the sigil reads on the pale stone.
  float disc = 0.16 * (1.0 - smoothstep(0.6, 0.98, r)) * ign * (1.0 - dis);
  outCol += pc * disc;
  return vec4(outCol * k, (ink * 0.9 + disc) * k);
}

vec4 scorch(vec2 p) {
  float r = length(p);
  float fadeStart = uParams.x;
  float n = noiseAt(p * 0.45 + uSeed).r;
  float edge = 0.62 + (n - 0.5) * 0.5;
  float burnt = 1.0 - aaStep(edge, r);
  float dis = smoothstep(fadeStart, 1.0, uP);
  float alive = aaStep(dis, noiseAt(p * 0.9 + uSeed * 2.0).b * 0.9 + 0.05);
  float a = burnt * alive * 0.72 * smoothstep(0.0, 0.05, uP);
  vec3 dark = mix(vec3(0.06, 0.03, 0.08), vec3(0.18, 0.08, 0.1), smoothstep(edge - 0.2, edge, r));
  float cells = noiseAt(p * 1.2 + uSeed * 3.0).g;
  float crackGlow = (1.0 - smoothstep(0.03, 0.12, 1.0 - cells)) * burnt;
  float ember = crackGlow * (1.0 - smoothstep(0.0, 0.55, uP)) * alive;
  vec3 glowCol = rampColor(uRamps, uRampRow, 0.55 + 0.4 * (1.0 - uP)) * uColor;
  return vec4(dark * a + glowCol * ember * 1.4, a);
}

vec4 frostDecal(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float n = noiseAt(p * 0.6 + uSeed).r;
  float spikes = abs(fract((a / VFX_TAU) * 14.0 + uSeed) - 0.5) * 2.0;
  float spikeLen = 0.55 + 0.4 * vfxHash(vec2(floor((a / VFX_TAU) * 14.0 + uSeed), uSeed));
  float spike = (1.0 - aaStep(0.18 * (1.0 - r / spikeLen), spikes)) * (1.0 - aaStep(spikeLen, r));
  float patchMask = 1.0 - aaStep(0.45 + n * 0.25, r);
  float grow = easeOut(clamp(uP / 0.12, 0.0, 1.0));
  float reach = grow * 1.0;
  float dis = smoothstep(uParams.x, 1.0, uP);
  float alive = aaStep(dis, noiseAt(p + uSeed * 1.7).b * 0.9 + 0.05) * (1.0 - aaStep(reach, r));
  float shape = max(spike, patchMask * 0.85) * alive;
  float sparkle = step(0.93, vfxHash(floor(p * 18.0) + floor(uAge * 6.0))) * shape;
  vec3 col = mix(vec3(0.75, 0.93, 1.0), vec3(1.0), toonBand(1.0 - r, 3.0) * 0.5);
  float alpha = shape * 0.55;
  return vec4(col * alpha + vec3(0.6, 0.9, 1.0) * sparkle * 0.8 + uColor * shape * 0.25, alpha);
}

vec4 crackDecal(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  // Radial cracks from a jagged centre.
  float rays = 9.0;
  float s = (a / VFX_TAU + 0.5) * rays + uSeed * 3.0;
  float idx = floor(s);
  float wob = (noiseAt(vec2(r * 0.35 + idx * 0.13, uSeed)).r - 0.5) * 0.5;
  float f = abs(fract(s + wob * (r + 0.2)) - 0.5) * 2.0;
  float len1 = mix(0.55, 1.0, vfxHash(vec2(idx, uSeed)));
  float line = (1.0 - aaStep(0.07 * (1.0 - r / len1) + 0.015, f)) * (1.0 - aaStep(len1, r)) * step(0.08, r);
  float cells = noiseAt(p * 0.8 + uSeed).g;
  float web = (1.0 - smoothstep(0.02, 0.06, 1.0 - cells)) * (1.0 - smoothstep(0.2, 0.55, r));
  float shape = max(line, web);
  float grow = easeOut(clamp(uP / 0.1, 0.0, 1.0));
  float reach = 1.0 - aaStep(grow, r);
  float dis = smoothstep(uParams.x, 1.0, uP);
  float alive = 1.0 - dis;
  float glowK = 1.0 - smoothstep(0.0, 0.4, uP);
  vec3 dark = vec3(0.08, 0.06, 0.16);
  float alpha = shape * reach * alive * 0.8;
  vec3 hot = rampColor(uRamps, uRampRow, 0.75) * uColor * glowK;
  return vec4(dark * alpha + hot * shape * reach * alive * 1.2, alpha);
}

vec4 holyGlyph(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x) + uAge * 0.6;
  float rays = abs(fract(a / VFX_TAU * 16.0) - 0.5) * 2.0;
  float ray = (1.0 - aaStep(0.18 * (1.0 - r), rays)) * step(0.42, r) * (1.0 - aaStep(0.95, r));
  float ring = (1.0 - aaStep(0.025, abs(r - 0.38))) + (1.0 - aaStep(0.018, abs(r - 0.3)));
  float crossv = (1.0 - aaStep(0.04, abs(p.x))) * step(r, 0.27) + (1.0 - aaStep(0.04, abs(p.y))) * step(r, 0.27);
  float shape = clamp(ray + ring + crossv, 0.0, 1.0);
  float ign = easeOut(clamp(uP / 0.15, 0.0, 1.0));
  float dis = smoothstep(uParams.x, 1.0, uP);
  float alive = aaStep(dis, noiseAt(p * 0.8 + uSeed).r);
  vec3 col = rampColor(uRamps, uRampRow, 0.7 + 0.3 * shape) * uColor;
  float ink = shape * ign * alive;
  return vec4(col * ink * 1.1, ink * 0.7);
}

vec4 lightPool(vec2 p) {
  float r = length(p);
  float fall = exp(-r * r * 2.4) * (1.0 - smoothstep(0.75, 1.0, r));
  float b = toonBand(fall, 3.0) * 0.8 + fall * 0.2;
  float env = smoothstep(0.0, 0.12, uP) * (1.0 - smoothstep(0.35, 1.0, uP));
  return bounded(uColor, b * env * 0.32, b * b * env * 0.12);
}

vec4 godRays(vec2 p) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float count = uParams.x;
  float rot = uAge * 0.18;
  float u = (a / VFX_TAU + 0.5) + rot / VFX_TAU;
  float n1 = noiseAt(vec2(u * count / 8.0, uSeed)).r;
  float n2 = noiseAt(vec2(u * count / 5.0 + 0.37, uSeed + 0.5)).b;
  float ray = smoothstep(0.42, 0.72, n1) + smoothstep(0.5, 0.8, n2) * 0.7;
  float fall = (1.0 - smoothstep(0.08, 1.0, r)) * smoothstep(0.0, 0.12, r);
  float core = exp(-r * r * 12.0);
  float env = smoothstep(0.0, 0.2, uP) * (1.0 - smoothstep(0.7, 1.0, uP));
  vec3 col = rampColor(uRamps, uRampRow, 0.6 + 0.4 * core) * uColor;
  float v = (ray * fall * 0.9 + core * 0.8) * env;
  return bounded(col, v * 0.38, core * env * 0.25);
}

// ---------------------------------------------------------------- columns of light / fire / frost / shadow
// Cylindrical billboard (y locked): vP.x across −1…1, vP.y bottom −1 … top 1.
// uParams: x = style (0 light, 1 fire, 2 frost, 3 shadow).
vec4 column(vec2 p) {
  float h = p.y * 0.5 + 0.5;
  // Fades in over the first ~0.5 world units, so it rises out of the token without a seam.
  float emerge = smoothstep(0.08, 0.55, h * 2.0 * uSize.y);
  float across = abs(p.x);
  float style = uParams.x;
  float rise = easeOut(clamp(uP / 0.18, 0.0, 1.0));
  float top = rise;
  float fadeOut = 1.0 - smoothstep(0.6, 1.0, uP);
  // Width: narrow toward the top, flared base.
  float width = mix(0.55, 0.32, h) + 0.35 * exp(-h * 9.0);
  float scroll = uAge * (style > 0.5 && style < 1.5 ? 2.4 : 1.2);
  vec4 n = noiseAt(vec2(p.x * 0.35 + uSeed, h * 0.55 - scroll));
  float edgeN = (n.r - 0.5) * 0.35;
  float body = 1.0 - aaStep(width + edgeN * width, across);
  float core = 1.0 - aaStep(width * 0.38 + edgeN * 0.1, across);
  float topMask = 1.0 - smoothstep(top - 0.25, top, h);
  float heat = clamp(1.0 - across / max(width, 0.01), 0.0, 1.0) * (1.0 - h * 0.5);
  heat = toonBand(clamp(heat + n.g * 0.25 - 0.1, 0.0, 1.0), 4.0);
  vec3 col = rampColor(uRamps, uRampRow, heat * 0.9 + 0.1) * uColor;
  // Streaks moving up the shaft.
  float streak = smoothstep(0.62, 0.9, noiseAt(vec2(p.x * 1.4 + uSeed * 3.0, h * 0.18 - uAge * 1.6)).b) * body;
  float base = exp(-h * 14.0) * (1.0 - smoothstep(0.0, 1.0, across)) * 0.6;
  float alpha = 0.0;
  if (style > 2.5) {
    // Shadow: dark covering smoke with a violet rim.
    alpha = body * topMask * 0.55 * fadeOut * emerge;
    vec3 dark = vec3(0.05, 0.02, 0.08) * alpha;
    vec3 rim = col * (body - core) * topMask * 0.6;
    return vec4((dark + rim) * fadeOut, alpha);
  }
  // Painted shaft (the token behind stays readable through it), hot core and streaks only.
  float cover = ((body * 0.32 + core * 0.22) * topMask + base * 0.4) * emerge;
  float hot = (core * 0.3 + streak * 0.25) * topMask * (0.35 + 0.65 * hotEnv());
  return bounded(col, cover * fadeOut, hot * fadeOut * emerge);
}

// ---------------------------------------------------------------- projectile heads
vec4 orb(vec2 p) {
  // Comet: round hot core + a teardrop of flame licks streaming back along the screen-space
  // flight direction. uParams.x = core radius, uParams.y = tail length (local units).
  vec2 back = -vScreenDir;
  float along = dot(p, back);
  vec2 side = vec2(-back.y, back.x);
  float across = dot(p, side);
  float r = length(p);
  float R = uParams.x;
  float L = uParams.y * 0.55;
  vec2 nuv = vec2(along * 0.8 - uAge * 2.6, across * 0.8) + uSeed;
  float n = noiseAt(nuv).r;
  float n2 = noiseAt(nuv * 2.3 + 0.37).b;
  float a = max(along, 0.0);
  // Allowed half width: the core circle, narrowing to a point at the end of the tail.
  float halfW = R * mix(1.0, 0.0, clamp(a / max(L, 0.001), 0.0, 1.0)) + (n - 0.5) * 0.08 * (a / max(L, 0.001));
  float wob = (n2 - 0.5) * 0.05;
  float body = along < 0.0 ? 1.0 - aaStep(R + wob, r) : 1.0 - aaStep(halfW + wob, abs(across));
  body = max(body, 1.0 - aaStep(R + wob, r));
  float heat = along < 0.0 ? 1.0 - r / max(R, 0.001) : 1.0 - abs(across) / max(halfW, 0.02);
  heat = clamp(heat * 1.2 - a / max(L, 0.001) * 0.55 + 0.1, 0.0, 1.0);
  float hb = toonBand(heat, 4.0);
  vec3 col = rampColor(uRamps, uRampRow, hb * 0.66 + 0.34) * uColor;
  // Thin ink rim (comic outline) around the core.
  float rim = smoothstep(R - 0.05, R - 0.015, r) * step(along, 0.02) * body;
  col = mix(col, rampColor(uRamps, uRampRow, 0.2) * 0.7, rim * 0.6);
  // Soft halo, faded out well inside the quad.
  float edgeFade = 1.0 - smoothstep(0.6, 0.98, r);
  float halo = exp(-r * r / max(R * R * 4.5, 0.001)) * 0.5 * edgeFade;
  vec3 haloCol = rampColor(uRamps, uRampRow, 0.7) * uColor;
  vec3 outCol = col * body + haloCol * halo * (1.0 - body);
  float alpha = body * 0.95 + halo * (1.0 - body) * 0.25;
  return vec4(outCol * edgeFade, alpha * edgeFade);
}

vec4 spriteHead(vec2 p) {
  // Aligned heads point along +x; atlas sprites point up (+y): rotate the lookup.
  vec2 lp = uParams.z > 0.5 ? vec2(-p.y, p.x) : p;
  vec4 t = atlasCell(uCell, lp * 0.5 + 0.5);
  float cov = t.r;
  float hb = toonBand(t.g, 3.0);
  vec3 col = rampColor(uRamps, uRampRow, clamp(hb * 0.85 + 0.15, 0.0, 1.0)) * uColor;
  col *= mix(0.65, 1.1, smoothstep(0.55, 0.6, t.b));
  float additive = uParams.w;
  return vec4(col * cov, cov * (1.0 - additive * 0.6));
}

void main() {
  vec2 p = vP;
  vec4 c;
  if (uMode < 0.5) c = glow(p);
  else if (uMode < 1.5) c = starburst(p);
  else if (uMode < 2.5) c = crossFlare(p);
  else if (uMode < 3.5) c = ringFlash(p);
  else if (uMode < 4.5) c = shockwave(p);
  else if (uMode < 5.5) c = sigil(p);
  else if (uMode < 6.5) c = scorch(p);
  else if (uMode < 7.5) c = frostDecal(p);
  else if (uMode < 8.5) c = crackDecal(p);
  else if (uMode < 9.5) c = holyGlyph(p);
  else if (uMode < 10.5) c = lightPool(p);
  else if (uMode < 11.5) c = godRays(p);
  else if (uMode < 12.5) c = orb(p);
  else if (uMode < 13.5) c = spriteHead(p);
  else if (uMode < 14.5) c = column(p);
  else c = rayFan(p);
  // M3: radial modes fade out before the quad's square edge.
  if (uMode < 11.5 || uMode > 14.5) c *= 1.0 - smoothstep(0.9, 1.0, length(p));
  c *= uOpacity;
  if (c.a <= 0.0 && dot(c.rgb, vec3(1.0)) < 0.002) discard;
  gl_FragColor = c;
  // M2: standing cards are depth-tested at a point `uCameraBias` nearer along the view ray, and
  // never below the floor plane (there: the ray's floor hit), so they neither clip into the table
  // nor into the token they belong to, but stay hidden behind what is really in front of them.
  if (uFloorY > -50.0) {
    float dist = length(vView);
    vec3 q = vView * max(dist - uCameraBias, 0.6) / dist;
    vec3 n = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vec3 p0 = (viewMatrix * vec4(0.0, uFloorY, 0.0, 1.0)).xyz;
    float den = dot(n, vView);
    float s = abs(den) > 1e-6 ? dot(n, p0) / den : -1.0;
    if (s > 0.0 && s < length(q) / dist) q = vView * s;
    vec4 clip = projectionMatrix * vec4(q, 1.0);
    gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
  } else {
    gl_FragDepth = gl_FragCoord.z;
  }
  // Linear HDR → Arcane tone curve (screen, low tier) or untouched into the HalfFloat composer.
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
