// Glow cards: soft camera-facing light halos (the low tier's bloom stand-in). One instanced draw;
// each card fades on its own from its birth time, so the CPU only writes a card when it spawns.
attribute vec4 iCenter;   // xyz world centre, w radius (world units)
attribute vec4 iColor;    // rgb linear colour × intensity, a = born (runtime seconds)
attribute float iLife;    // seconds

uniform float uTime;

varying vec2 vP;
varying vec3 vColor;
varying float vK;

void main() {
  float age = uTime - iColor.a;
  float t = age / max(iLife, 1e-3);
  // Dead or unborn cards collapse to nothing.
  float alive = step(0.0, age) * step(t, 1.0);
  // Quick swell, long soft fall-off (a bloom halo, not a flash).
  vK = smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t) * alive;
  vColor = iColor.rgb;
  vP = position.xy * 2.0;
  vec4 mv = viewMatrix * vec4(iCenter.xyz, 1.0);
  float r = iCenter.w * mix(0.85, 1.1, t) * alive;
  mv.xy += position.xy * 2.0 * r;
  // Halos sit in front of the light they belong to (no clipping into the token or the table).
  mv.xyz += normalize(-mv.xyz) * min(r, 1.0);
  gl_Position = projectionMatrix * mv;
}
