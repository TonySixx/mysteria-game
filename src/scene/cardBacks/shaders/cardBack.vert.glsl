// Card-back surface (WP-ASSET-CARDBACKS). View-space position feeds the tangent frame built from
// derivatives in the fragment shader, so any mesh works (card__back, deck__back, preview quads)
// as long as UV0 spans the back face upright.
//
// UV0 follows the glTF convention of the GLB card meshes (origin at the top-left of the back,
// v grows down), while the textures load with three's default flipY: flip v once here so the
// shader works in "v grows up" card space.
varying vec2 vUv;
varying vec3 vViewPos;

void main() {
  vUv = vec2(uv.x, 1.0 - uv.y);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
