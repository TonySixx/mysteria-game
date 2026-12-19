// Shared helpers for every VFX shader (prepended by vfx/runtime/shaders/index.ts).
#ifndef VFX_COMMON
#define VFX_COMMON

#define VFX_PI 3.14159265
#define VFX_TAU 6.2831853
#define VFX_RAMP_ROWS 16.0

#ifndef VFX_VERTEX
// Hard toon steps with a thin anti-aliased edge: `bands` levels between 0 and 1.
float toonBand(float x, float bands) {
  float s = x * bands;
  float f = fract(s);
  float w = max(fwidth(s), 0.0001) * 0.75;
  return (floor(s) + smoothstep(0.5 - w, 0.5 + w, f)) / bands;
}

#endif

// Colour from a toon ramp row (0…15) of ramps.png at position x (0 edge … 1 hot core).
vec3 rampColor(sampler2D ramps, float row, float x) {
  return texture2D(ramps, vec2(clamp(x, 0.004, 0.996), 1.0 - (row + 0.5) / VFX_RAMP_ROWS)).rgb;
}

float vfxHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

#ifndef VFX_VERTEX
// Screen-space-stable anti-aliased step for SDF edges.
float aaStep(float edge, float x) {
  float w = max(fwidth(x), 0.0001);
  return smoothstep(edge - w, edge + w, x);
}
#endif

#endif
