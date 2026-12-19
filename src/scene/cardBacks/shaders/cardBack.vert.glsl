// Card-back surface (WP-ASSET-CARDBACKS). View-space position feeds the tangent frame built from
// derivatives in the fragment shader, so any mesh works (card__back, deck__back, preview quads)
// as long as UV0 spans the back face upright.
//
// UV0 follows the glTF convention of the GLB card meshes (origin at the top-left of the back,
// v grows down), while the textures load with three's default flipY: flip v once here so the
// shader works in "v grows up" card space.
//
// vPhase: a per-card time offset from the card's world position, so the cards of a fan or both
// decks do not pulse in lockstep. A smooth function (not a hash) so a moving card only drifts
// its phase instead of flickering.
uniform float uPhase;
varying vec2 vUv;
varying vec3 vViewPos;
varying float vPhase;

void main() {
  vUv = vec2(uv.x, 1.0 - uv.y);
  vPhase = dot(modelMatrix[3].xyz, vec3(1.37, 0.71, 1.13)) * uPhase;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
