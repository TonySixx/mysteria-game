// Card-back surface (WP-ASSET-CARDBACKS). View-space position feeds the tangent frame built from
// derivatives in the fragment shader, so any mesh works (card__back, deck__back, preview quads)
// as long as UV0 spans the back face upright.
varying vec2 vUv;
varying vec3 vViewPos;

void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
