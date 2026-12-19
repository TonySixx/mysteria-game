// Floating combat numbers: one instanced quad per glyph (+ one comic starburst behind each
// number). Sized in screen pixels so they stay crisp and readable at every tier and DPR.
attribute vec3 iAnchor;
attribute vec4 iA;     // x offset (em), glyph index (-1 = starburst), rotation (rad), scale
attribute vec4 iB;     // birth time, life, seed, stack offset (em)
attribute vec4 iColor; // fill rgb, kind (0 damage, 1 heal, 2 buff, 3 mana)

uniform float uTime;
uniform vec2 uViewport; // CSS px
uniform float uEm;      // number height in CSS px
uniform vec2 uGrid;     // atlas columns, rows

varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vColor;
varying float vFade;
varying float vBurst;
varying float vT;
varying float vSeed;

// 0 → overshoot → settle (comic pop).
float popCurve(float age) {
  if (age < 0.09) { float k = age / 0.09; return 1.45 * (1.0 - (1.0 - k) * (1.0 - k)); }
  if (age < 0.3) { float k = (age - 0.09) / 0.21; return mix(1.45, 1.0, k * k * (3.0 - 2.0 * k)); }
  return 1.0;
}

void main() {
  float age = uTime - iB.x;
  float life = iB.y;
  if (age < 0.0 || age > life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float t = age / life;
  bool burst = iA.y < 0.0;
  vec2 local = position.xy;
  float s = popCurve(age) * iA.w;
  float size = 1.0;
  if (burst) {
    size = 2.0;
    s = iA.w * (0.55 + 0.6 * (1.0 - (1.0 - min(age / 0.16, 1.0)) * (1.0 - min(age / 0.16, 1.0))));
    // After the pop the ink splash settles back to a small backing behind the digits.
    s *= mix(1.0, 0.72, smoothstep(0.2, 0.5, t));
  }
  vec2 em = vec2(iA.x, 0.0) + local * size;
  float c = cos(iA.z);
  float sn = sin(iA.z);
  em = vec2(c * em.x - sn * em.y, sn * em.x + c * em.y) * s;
  // Rise in the second half, stacked numbers start higher.
  float riseK = smoothstep(0.35, 1.0, t);
  em.y += riseK * 0.9 + iB.w;
  vec4 clip = projectionMatrix * viewMatrix * vec4(iAnchor, 1.0);
  clip.xy += em * uEm / (uViewport * 0.5) * clip.w;
  gl_Position = clip;

  float g = max(iA.y, 0.0);
  float col = mod(g, uGrid.x);
  float row = floor(g / uGrid.x);
  vUv = vec2((col + local.x + 0.5) / uGrid.x, (row + 0.5 - local.y) / uGrid.y);
  vLocal = local;
  vColor = iColor;
  // The splash fades with the digits (never lingers alone as a pale shape).
  vFade = 1.0 - smoothstep(0.78, 1.0, t);
  vBurst = burst ? 1.0 : 0.0;
  vT = t;
  vSeed = iB.z;
}
