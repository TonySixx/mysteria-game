uniform sampler2D uAtlas;
uniform sampler2D uRamps;

varying vec2 vUv;
varying vec4 vColor;
varying vec4 vParams;

void main() {
  vec4 tex = texture2D(uAtlas, vUv);
  float cov = tex.r;
  float a = cov * vColor.a;
  if (a < 0.003) discard;
  float heat = toonBand(tex.g, 3.0);
  vec3 col;
  if (vParams.y >= 0.0) {
    // Ramp colour by banded heat; the sprite cools as it ages.
    float h = clamp(heat * (1.1 - 0.5 * vParams.w) + 0.08, 0.0, 1.0);
    col = rampColor(uRamps, vParams.y, h) * vColor.rgb;
  } else {
    col = mix(vColor.rgb, vec3(1.0) * max(1.0, dot(vColor.rgb, vec3(0.333))), heat * vParams.x);
  }
  float additive = vParams.z;
  // Alpha-blended sprites (smoke, shards, rocks, leaves) get a two-tone toon shade from B.
  col *= mix(mix(0.6, 1.12, smoothstep(0.55, 0.6, tex.b)), 1.0, additive);
  // Glowing sprites still cover a little so they stay saturated on the pale stone.
  gl_FragColor = vec4(col * a, a * (1.0 - additive * 0.62));
  // Linear → output space (sRGB on screen, linear into the HalfFloat composer).
  #include <colorspace_fragment>
}
