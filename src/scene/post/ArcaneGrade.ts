/**
 * The grade of the composer (medium/high tiers): the Arcane tone curve (toneCurve.ts) on every
 * pixel except card art, plus an optional vignette. Shares one EffectPass with bloom and runs
 * after it.
 *
 * Card art writes alpha 0 into the HDR scene buffer (artMaterial.ts). This effect reads that
 * marker from `inputBuffer` (the scene as rendered; bloom's blend changes the alpha of
 * `inputColor`) and leaves art pixels as they are, only clamped to 1 where a bloom halo spills
 * over them, so art looks the same with and without post-processing.
 */
import { BlendFunction, Effect } from 'postprocessing';
import { Uniform } from 'three';
import { TONE_CURVE_GLSL } from './toneCurve';

const FRAGMENT = /* glsl */ `
uniform float uVignette;
${TONE_CURVE_GLSL}
void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
  float notArt = clamp( texture2D( inputBuffer, uv ).a, 0.0, 1.0 );
  vec3 c = mix( min( inputColor.rgb, vec3( 1.0 ) ), arcaneToneCurve( inputColor.rgb ), notArt );
  vec2 d = ( uv - 0.5 ) * vec2( 1.0, 0.92 );
  c *= 1.0 - uVignette * smoothstep( 0.42, 0.95, length( d ) * 1.42 );
  outputColor = vec4( c, 1.0 );
}`;

export class ArcaneGradeEffect extends Effect {
  constructor({ vignette = 0.3 }: { vignette?: number } = {}) {
    super('ArcaneGradeEffect', FRAGMENT, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map<string, Uniform>([['uVignette', new Uniform(vignette)]]),
    });
  }
}
