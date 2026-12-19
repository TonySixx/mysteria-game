varying vec2 vP;
varying vec3 vColor;
varying float vK;

void main() {
  float r = length(vP);
  if (r >= 1.0 || vK <= 0.0) discard;
  // Soft Gaussian-like halo, windowed to the card (no square edge).
  float fall = exp(-r * r * 4.0) * (1.0 - smoothstep(0.7, 1.0, r));
  // Pure additive light: it never darkens or covers (GlowCards blends ONE, ONE and keeps alpha).
  gl_FragColor = vec4(vColor * fall * vK, 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
