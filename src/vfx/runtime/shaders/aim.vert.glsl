// Aim ribbon: a broad camera-facing ribbon along a cubic Bézier, evaluated on the GPU (the CPU
// only sets four control points). aT 0…1 along the curve, aSide −1 / +1 across.
attribute float aT;
attribute float aSide;

uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uP2;
uniform vec3 uP3;
uniform float uWidth;     // world units
uniform float uLength;    // approximate curve length (rune spacing in world units)
uniform float uHead;      // 0…1 drawn up to here

varying vec2 vUv;         // x = world distance along the curve, y = 0…1 across
varying float vT;

vec3 bez(float t) {
  float u = 1.0 - t;
  return u * u * u * uP0 + 3.0 * u * u * t * uP1 + 3.0 * u * t * t * uP2 + t * t * t * uP3;
}

vec3 bezD(float t) {
  float u = 1.0 - t;
  return 3.0 * u * u * (uP1 - uP0) + 6.0 * u * t * (uP2 - uP1) + 3.0 * t * t * (uP3 - uP2);
}

void main() {
  // Vertices beyond the head gather at the head (no geometry ahead of it).
  float t = min(aT, uHead);
  vec3 p = bez(t);
  vec3 tangent = normalize(bezD(t) + vec3(1e-5, 0.0, 0.0));
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(tangent, toCam) + vec3(0.0, 1e-5, 0.0));
  // Tapered tail (the caster end), full body, slightly narrower towards the head.
  float w = uWidth * smoothstep(0.0, 0.1, t) * mix(1.0, 0.8, t);
  p += side * aSide * w * 0.5;
  vUv = vec2(t * uLength, aSide * 0.5 + 0.5);
  vT = t;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
