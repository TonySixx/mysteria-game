// Camera-facing strip through a polyline (trails, ribbons, beams). Two vertices per point;
// the CPU writes point positions, the shader expands them sideways in view space.
attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aSide;
attribute vec3 aAlong; // t (0 tail … 1 head), distance from the head (world units), width multiplier

uniform float uWidth;

varying vec2 vUv;      // x = distance from head, y = across 0…1
varying float vT;

void main() {
  vec4 mvP = viewMatrix * vec4(position, 1.0);
  vec4 mvA = viewMatrix * vec4(aPrev, 1.0);
  vec4 mvB = viewMatrix * vec4(aNext, 1.0);
  vec2 dir = mvB.xy - mvA.xy;
  float l = length(dir);
  dir = l > 1e-5 ? dir / l : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  mvP.xy += n * aSide * 0.5 * uWidth * aAlong.z;
  mvP.xyz += normalize(-mvP.xyz) * 0.35;
  gl_Position = projectionMatrix * mvP;
  vUv = vec2(aAlong.y, aSide * 0.5 + 0.5);
  vT = aAlong.x;
}
