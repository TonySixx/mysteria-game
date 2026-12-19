uniform sampler2D uArt;
uniform float uHasArt;
uniform vec3 uFallback;
uniform vec3 uGlowColor;

varying vec2 vUv;
varying vec3 vNormalW;
varying float vKind;
varying vec3 vColor;
varying float vGlow;
varying vec3 vLocal;

void main() {
  vec3 n = normalize(vNormalW);
  float lit = dot(n, normalize(vec3(0.35, 0.85, 0.4))) * 0.5 + 0.5;
  float band = toonBand(lit, 3.0);
  vec3 col;
  if (vKind < 0.5) {
    // Art face: the unit's own art, unlit (style bible: art is never shaded).
    col = uHasArt > 0.5 ? texture2D(uArt, vUv).rgb : uFallback * mix(0.8, 1.05, band);
    col += uGlowColor * vGlow * 0.25;
  } else if (vKind < 1.5) {
    // Rock interior: banded stone, glowing violet while the token breaks.
    col = vColor * mix(0.55, 1.1, band) + uGlowColor * vGlow * 1.6;
  } else {
    col = vColor * mix(0.65, 1.25, band) + vec3(1.0) * pow(band, 6.0) * 0.4;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
