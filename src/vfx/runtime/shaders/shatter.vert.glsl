// Token shatter: every chunk of one merged geometry flies on its own analytic arc (radial +
// up, gravity, tumble, lands and slides on the table, shrinks away). One draw per burst.
attribute vec3 aCenter; // chunk centre in token space
attribute vec2 aInfo;   // chunk index, kind (0 art face, 1 rock interior, 2 gem)
attribute vec3 aColor;  // rock / gem colour (linear)

uniform float uT;
uniform float uLife;
uniform float uSeed;
uniform vec3 uOrigin;
uniform mat3 uBasis;    // token orientation (tilt toward the camera)
uniform float uFloor;

varying vec2 vUv;
varying vec3 vNormalW;
varying float vKind;
varying vec3 vColor;
varying float vGlow;
varying vec3 vLocal;

float h(float x) { return fract(sin(x * 91.3458 + uSeed * 47.123) * 43758.5453); }

mat3 rotAxis(vec3 a, float ang) {
  float s = sin(ang);
  float c = cos(ang);
  float oc = 1.0 - c;
  return mat3(
    oc * a.x * a.x + c, oc * a.x * a.y + a.z * s, oc * a.z * a.x - a.y * s,
    oc * a.x * a.y - a.z * s, oc * a.y * a.y + c, oc * a.y * a.z + a.x * s,
    oc * a.z * a.x + a.y * s, oc * a.y * a.z - a.x * s, oc * a.z * a.z + c);
}

void main() {
  float id = aInfo.x;
  float h1 = h(id + 1.0);
  float h2 = h(id + 7.0);
  float h3 = h(id + 13.0);
  vec3 c = uBasis * aCenter;
  vec2 radial = length(c.xz) > 0.02 ? normalize(c.xz) : normalize(vec2(h1 - 0.5, h2 - 0.5) + 0.001);
  float burst = aInfo.y > 1.5 ? 1.25 : 1.0;
  vec3 v0 = vec3(radial.x, 0.0, radial.y) * (1.4 + 2.0 * h1) * burst + vec3(0.0, 2.6 + 2.2 * h2, 0.0);
  float g = 12.0;
  float y0 = c.y + uOrigin.y;
  float disc = v0.y * v0.y + 2.0 * g * max(y0 - uFloor, 0.0);
  float tl = (v0.y + sqrt(disc)) / g;
  float t = min(uT, tl);
  vec3 p = c + v0 * t + vec3(0.0, -0.5 * g * t * t, 0.0);
  float after = max(uT - tl, 0.0);
  p.xz += v0.xz * 0.12 * (1.0 - exp(-after * 5.0));
  vec3 axis = normalize(vec3(h2 - 0.5, h3 - 0.5, h1 - 0.5) + vec3(0.001));
  float spin = (4.0 + 7.0 * h3) * (t + 0.1 * (1.0 - exp(-after * 5.0)));
  mat3 R = rotAxis(axis, spin);
  float shrink = 1.0 - smoothstep(uLife - 0.5, uLife, uT);
  vec3 local = uBasis * (R * position) * shrink;
  vec3 world = uOrigin + p + local;
  vNormalW = normalize(uBasis * (R * normal));
  vUv = uv;
  vKind = aInfo.y;
  vColor = aColor;
  vGlow = 1.0 - smoothstep(0.0, 0.55, uT);
  vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
