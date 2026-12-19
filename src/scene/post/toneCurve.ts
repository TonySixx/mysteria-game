/**
 * The Arcane tone curve (ARCHITECTURE §6.7): IDENTITY below the knee (0.88), then a soft
 * exponential shoulder toward 1. The palette is authored in display colour, so everything up to
 * the knee (lit surfaces, UI-like props, the void) shows exactly the style-bible colour; only
 * HDR emissive (1.5–4, the part that blooms) is compressed. Hue-preserving: the curve runs on the
 * brightest channel and scales the colour, so a bright teal stays teal (bloom adds the white).
 *
 * The same curve runs on every tier: as the renderer's `CustomToneMapping` when there is no
 * composer (low tier) and in the grade pass of the composer (scene/post) otherwise. Card art and
 * text set `toneMapped: false` and are never graded.
 */
import { ShaderChunk } from 'three';

export const TONE_KNEE = 0.88;

/** GLSL: `vec3 arcaneToneCurve( vec3 color )`. */
export const TONE_CURVE_GLSL = /* glsl */ `
vec3 arcaneToneCurve( vec3 color ) {
  const float K = ${TONE_KNEE.toFixed(3)};
  color = max( color, vec3( 0.0 ) );
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak <= K ) return color;
  float mapped = K + ( 1.0 - K ) * ( 1.0 - exp( -( peak - K ) / ( 1.0 - K ) ) );
  return color * ( mapped / peak );
}`;

/** Same curve in TS (tests, CPU-side colour checks). */
export function toneCurve(rgb: readonly [number, number, number]): [number, number, number] {
  const c = rgb.map((v) => Math.max(0, v)) as [number, number, number];
  const peak = Math.max(...c);
  if (peak <= TONE_KNEE) return c;
  const mapped = TONE_KNEE + (1 - TONE_KNEE) * (1 - Math.exp(-(peak - TONE_KNEE) / (1 - TONE_KNEE)));
  return c.map((v) => (v * mapped) / peak) as [number, number, number];
}

const STOCK = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
let installed = false;

/**
 * Makes `renderer.toneMapping = CustomToneMapping` use the Arcane curve (exposure applies).
 * Call before the first program compiles (CanvasHost does at module load). Idempotent.
 */
export function installToneCurve(): void {
  if (installed) return;
  const chunk = ShaderChunk.tonemapping_pars_fragment;
  if (!chunk.includes(STOCK)) {
    if (chunk.includes('arcaneToneCurve')) installed = true;
    return;
  }
  ShaderChunk.tonemapping_pars_fragment = chunk.replace(
    STOCK,
    `${TONE_CURVE_GLSL}\nvec3 CustomToneMapping( vec3 color ) { return arcaneToneCurve( toneMappingExposure * color ); }`,
  );
  installed = true;
}
