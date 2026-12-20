uniform float uAge;
uniform float uCalm;
varying vec2 vUv;

float cloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = smoothstep(vec2(0.), vec2(1.), fract(p));
  return mix(mix(vfxHash(i), vfxHash(i + vec2(1, 0)), f.x),
             mix(vfxHash(i + vec2(0, 1)), vfxHash(i + 1.), f.x), f.y);
}

void main() {
  float t = uAge * mix(1., 0.55, uCalm);
  float y = vUv.y;
  vec2 p = vec2(vUv.x * 5., y * 4. - t * 1.85);
  float curl = cloud(p + vec2(0.7 * t, 0.)) - 0.5;
  p += vec2(curl, 0.25 * sin(p.x + t));
  float billows = 0.56 * cloud(p) + 0.29 * cloud(2.2 * p + t * 0.4) + 0.15 * cloud(5.5 * p);
  float x = vUv.x - 0.5 + (0.12 + y * 0.28) * curl + 0.07 * y * sin(7. * y - 2. * t);
  float width = 0.19 + 0.18 * y;
  float density = smoothstep(0.01, 0.56, billows - 0.49 * pow(abs(x) / width, 2.));
  float fade = smoothstep(0.09, 0.2, y) * (1. - smoothstep(0.39, 1., y));
  fade *= smoothstep(y * 0.48, y * 0.48 + 0.18, uAge) * (1. - smoothstep(3.2, 5.2, uAge - y * 0.8));
  vec3 col = mix(vec3(0.018, 0.012, 0.032), vec3(0.57, 0.53, 0.65), smoothstep(0.46, 0.86, billows + y * 0.18));
  col += vec3(1., 0.21, 0.03) * exp(-8. * y - 1.65 * uAge);

  // Tiny flecks carried by the updraft, fading before the last wisps.
  vec2 grid = vec2(x * 12., (y - t * 0.46) * 7.);
  grid.y += vfxHash(vec2(floor(grid.x), 5.)) * 3.;
  float seed = vfxHash(floor(grid));
  vec2 d = fract(grid) - vec2(0.3 + 0.4 * seed, 0.2 + 0.6 * vfxHash(floor(grid) + 2.));
  float spark = (1. - smoothstep(0.025, 0.12, length(d))) * step(0.73, seed);
  spark *= (1. - smoothstep(0.1, 0.31, abs(x))) * (1. - smoothstep(1., 3., uAge)) * (1. - uCalm);
  gl_FragColor = vec4(mix(col, vec3(2., 0.66, 0.12), spark), max(density * 0.93, spark) * fade);
  #include <colorspace_fragment>
}
