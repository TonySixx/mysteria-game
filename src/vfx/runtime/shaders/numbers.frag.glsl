uniform sampler2D uAtlas;
uniform vec3 uOutline;
uniform vec2 uShadowOffset; // in atlas uv

varying vec2 vUv;
varying vec2 vLocal;
varying vec4 vColor;
varying float vFade;
varying float vBurst;
varying float vT;
varying float vSeed;

// Colours stay <= 1 (bloom threshold >= 1): numbers never bloom and stay crisp.
vec4 starburst() {
  vec2 p = vLocal * 2.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float spikes = 11.0;
  float sector = (a / VFX_TAU + 0.5) * spikes + vSeed * 7.0;
  float f = fract(sector);
  float tip = mix(0.72, 1.0, vfxHash(vec2(floor(sector), vSeed)));
  float edge = mix(0.5, tip, 1.0 - abs(f * 2.0 - 1.0));
  float inside = 1.0 - aaStep(edge, r);
  float ink = 1.0 - aaStep(edge + 0.07, r);
  float kind = vColor.a;
  // damage, heal, buff, mana, debuff, miss
  vec3 hot = kind < 0.5 ? vec3(1.0, 0.86, 0.3) : kind < 1.5 ? vec3(0.85, 1.0, 0.78) : kind < 2.5 ? vec3(1.0, 0.9, 0.5) : kind < 3.5 ? vec3(0.75, 0.95, 1.0) : kind < 4.5 ? vec3(0.85, 0.7, 1.0) : vec3(0.9, 0.9, 0.95);
  vec3 rim = kind < 0.5 ? vec3(1.0, 0.45, 0.12) : kind < 1.5 ? vec3(0.3, 0.85, 0.5) : kind < 2.5 ? vec3(0.95, 0.65, 0.15) : kind < 3.5 ? vec3(0.25, 0.7, 1.0) : kind < 4.5 ? vec3(0.45, 0.2, 0.8) : vec3(0.55, 0.55, 0.65);
  vec3 col = mix(rim, hot, toonBand(clamp(1.0 - r / edge, 0.0, 1.0), 3.0));
  // After the pop the splash settles into the ink colour and shrinks back behind the digits:
  // as it fades it only ever gets darker, never a pale shape over the floor.
  col = mix(col, uOutline, smoothstep(0.18, 0.5, vT));
  col = mix(uOutline, col, inside);
  float alpha = ink * 0.95 * vFade;
  return vec4(col * alpha, alpha);
}

vec4 glyph() {
  float sd = texture2D(uAtlas, vUv).r;
  float w = max(fwidth(sd) * 0.75, 0.002);
  float fill = smoothstep(0.5 - w, 0.5 + w, sd);
  float outline = smoothstep(0.24 - w, 0.24 + w, sd);
  float innerRim = fill * (1.0 - smoothstep(0.585 - w, 0.585 + w, sd));
  float shadowSd = texture2D(uAtlas, vUv - uShadowOffset).r;
  float shadow = smoothstep(0.24 - w, 0.24 + w, shadowSd) * 0.55;
  vec3 fillCol = vColor.rgb * mix(0.8, 1.0, smoothstep(-0.35, 0.3, vLocal.y));
  vec3 col = mix(uOutline, fillCol, fill);
  col = mix(col, mix(vColor.rgb, vec3(1.0), 0.6), innerRim * 0.85);
  float alpha = max(outline, shadow);
  vec3 outCol = col * outline + uOutline * 0.6 * shadow * (1.0 - outline);
  return vec4(outCol * vFade, alpha * vFade);
}

void main() {
  vec4 c = vBurst > 0.5 ? starburst() : glyph();
  if (c.a < 0.003) discard;
  gl_FragColor = c;
  // Linear → output space (sRGB on screen, linear into the HalfFloat composer).
  // Linear HDR → Arcane tone curve (screen, low tier) or untouched into the HalfFloat composer.
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
