/**
 * WIP (not yet compiled/verified): unlit card-art material.
 * Card illustrations are UNLIT (style bible §1.2): scene light, tone mapping and colour grading
 * never shift the painting. Masked window (circle on tokens/heroes, rounded rect on cards),
 * per-card focal offset/zoom, subtle vignette + bevel, flash/desaturate. Writes alpha 0 into the
 * HDR buffer as an "art" marker so the grade pass (scene/post) can skip these pixels.
 */
import { Color, MeshBasicMaterial, Vector3, Vector4, type ColorRepresentation, type Texture } from 'three';

export type ArtShape = 'circle' | 'roundRect' | 'rect';

export interface ArtFocus {
  x: number;
  y: number;
  scale: number;
}

export const DEFAULT_FOCUS: Readonly<ArtFocus> = { x: 0.5, y: 0.5, scale: 1 };

export interface ArtMaterialOptions {
  map?: Texture | null;
  shape?: ArtShape;
  aspect?: number;
  corner?: number;
  focus?: ArtFocus;
  vignette?: number;
  bevel?: number;
  placeholder?: ColorRepresentation;
  name?: string;
}

export interface ArtUniforms {
  uShape: { value: number };
  uAspect: { value: number };
  uCorner: { value: number };
  uFocus: { value: Vector3 };
  uVignette: { value: number };
  uBevel: { value: number };
  uFlash: { value: Vector4 };
  uDesaturate: { value: number };
  uHasMap: { value: number };
}

const SHAPES: Record<ArtShape, number> = { rect: 0, circle: 1, roundRect: 2 };

export interface ArtMaterial extends MeshBasicMaterial {
  userData: { art: ArtUniforms; [key: string]: unknown };
}

export function createArtMaterial(opts: ArtMaterialOptions = {}): ArtMaterial {
  const material = new MeshBasicMaterial({ name: opts.name ?? 'art', color: 0xffffff, map: opts.map ?? null, toneMapped: false }) as ArtMaterial;
  const focus = opts.focus ?? DEFAULT_FOCUS;
  const uniforms: ArtUniforms = {
    uShape: { value: SHAPES[opts.shape ?? 'circle'] },
    uAspect: { value: opts.aspect ?? 1 },
    uCorner: { value: opts.corner ?? 0.08 },
    uFocus: { value: new Vector3(focus.x, focus.y, focus.scale) },
    uVignette: { value: opts.vignette ?? 0.28 },
    uBevel: { value: opts.bevel ?? 0.35 },
    uFlash: { value: new Vector4(1, 1, 1, 0) },
    uDesaturate: { value: 0 },
    uHasMap: { value: opts.map ? 1 : 0 },
  };
  const placeholder = new Color(opts.placeholder ?? '#24184F');
  material.userData.art = uniforms;
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uPlaceholder: { value: placeholder } });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uShape; uniform float uAspect; uniform float uCorner; uniform vec3 uFocus;
        uniform float uVignette; uniform float uBevel; uniform vec4 uFlash; uniform float uDesaturate;
        uniform float uHasMap; uniform vec3 uPlaceholder;
        float arcaneArtEdge( vec2 uv ) {
          vec2 p = uv - 0.5;
          if ( uShape > 0.5 && uShape < 1.5 ) return length( p ) * 2.0;
          vec2 s = vec2( uAspect, 1.0 ) * 0.5;
          vec2 q = p * vec2( uAspect, 1.0 );
          float r = uShape > 1.5 ? uCorner : 0.0;
          vec2 d = abs( q ) - ( s - r );
          float dist = length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - r;
          return 1.0 + dist / min( s.x, s.y );
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        float artEdge = arcaneArtEdge( vUv );
        if ( artEdge > 1.0 ) discard;
        float zoom = max( uFocus.z, 1.0 );
        vec2 halfWin = vec2( 0.5 / zoom );
        vec2 centre = clamp( uFocus.xy, halfWin, 1.0 - halfWin );
        vec2 artUv = centre + ( vUv - 0.5 ) / zoom;
        vec4 artTexel = uHasMap > 0.5 ? texture2D( map, artUv ) : vec4( uPlaceholder, 1.0 );
        diffuseColor.rgb *= artTexel.rgb;
        float grey = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( grey ), uDesaturate );
        diffuseColor.rgb *= 1.0 - uVignette * smoothstep( 0.45, 1.0, artEdge );
        diffuseColor.rgb *= 1.0 - uBevel * smoothstep( 0.86, 1.0, artEdge );
        diffuseColor.rgb = mix( diffuseColor.rgb, uFlash.rgb, uFlash.a );`,
      )
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 0.0;\n#endif');
  };
  material.customProgramCacheKey = () => 'arcane-art-v1';
  return material;
}
