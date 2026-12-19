// Persistent token overlays (divine shield, frost shell, stealth, silence, auras): shared vertex
// stage. Object space is the token's: y up from the token's base, radius ~TOKEN.diameter / 2.
uniform float uAmount;    // 0…1 grow / collapse, 1…2 pop (break) progress
uniform float uTime;
uniform float uHeight;    // geometry height (object units) for the 0…1 height varying

varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec2 vUv;
varying float vH;         // 0 at the base … 1 at the top
varying vec3 vObj;

void main() {
  vUv = uv;
  vObj = position;
  vH = clamp(position.y / max(uHeight, 1e-3), 0.0, 1.0);
  float pop = clamp(uAmount - 1.0, 0.0, 1.0);
  // A breaking overlay bursts outward a little before it is gone.
  vec3 p = position * (1.0 + pop * 0.22 * (1.0 - pop * 0.4));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormalV = normalize(normalMatrix * normal);
  vViewDir = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
