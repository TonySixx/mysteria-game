/**
 * Unlit card-art material (style bible §1.2, ARCHITECTURE §6.7): scene light, tone mapping and
 * the colour grade never shift the painting. Masked window (circle on tokens/heroes, rounded
 * rect on cards), per-card focal offset/zoom (`getCardArtFocus`), subtle vignette + bevel,
 * flash and desaturate for hit/death/silence feedback.
 *
 * - The texture is a custom sampler (`uArtMap`), always bound (1×1 placeholder until the art
 *   arrives), so swapping art never recompiles.
 * - UV convention (`uvOrigin`): textures follow three's default `flipY = true` (art cache, video,
 *   canvas). Geometry built in three (CircleGeometry, PlaneGeometry) has v up: `'three'`, the
 *   default here. GLB art parts use glTF UV0 (v = 0 at the image's top edge): `'gltf'`, which
 *   `materialForSlot('M_Art')` / `applySlotMaterials` set. Either way the art shows upright; no
 *   consumer flips geometry or textures.
 * - Opaque art writes alpha 0 into the HDR buffer: the grade pass (scene/post) uses it as the
 *   "art" marker and leaves those pixels untouched, so art looks the same with and without post.
 * - Output stays ≤ 1 (no bloom from art), `toneMapped: false`.
 */
import { Color, DataTexture, MeshBasicMaterial, SRGBColorSpace, Vector3, Vector4, type ColorRepresentation, type Texture } from 'three';

export type ArtShape = 'circle' | 'roundRect' | 'rect';

/** Where v = 0 is on the art face: `'three'` = image bottom (three geometry), `'gltf'` = image top (GLB). */
export type ArtUvOrigin = 'three' | 'gltf';

export interface ArtFocus {
  /** Focal point in UV (0..1, y up). */
  x: number;
  y: number;
  /** Zoom ≥ 1 (1 = whole picture). */
  scale: number;
}

export const DEFAULT_FOCUS: Readonly<ArtFocus> = { x: 0.5, y: 0.5, scale: 1 };

export interface ArtMaterialOptions {
  map?: Texture | null;
  shape?: ArtShape;
  /** Window width / height (rect shapes). */
  aspect?: number;
  /** Corner radius of `roundRect`, relative to the shorter side. */
  corner?: number;
  focus?: ArtFocus;
  /** Edge darkening 0..1 (default 0.28). */
  vignette?: number;
  /** Inner bevel shadow at the window edge 0..1 (default 0.35). */
  bevel?: number;
  /** Thin dark ink line just inside the window edge, where the art meets its frame 0..1 (default 0.85). */
  ink?: number;
  /** Colour shown until the art arrives. */
  placeholder?: ColorRepresentation;
  /** UV convention of the geometry (default `'three'`; GLB art parts: `'gltf'`). */
  uvOrigin?: ArtUvOrigin;
  name?: string;
}

export interface ArtUniforms {
  uArtMap: { value: Texture };
  uHasMap: { value: number };
  uShape: { value: number };
  uAspect: { value: number };
  uCorner: { value: number };
  uFocus: { value: Vector3 };
  uVignette: { value: number };
  uBevel: { value: number };
  /** Thin dark ink line just inside the window edge (0 = off). */
  uInk: { value: number };
  /** rgb = flash colour, a = amount. */
  uFlash: { value: Vector4 };
  uDesaturate: { value: number };
  uPlaceholder: { value: Color };
  /** 1 = geometry has glTF UVs (v flipped before sampling). */
  uFlipV: { value: number };
}

const SHAPES: Record<ArtShape, number> = { rect: 0, circle: 1, roundRect: 2 };

export type ArtMaterial = MeshBasicMaterial & { userData: { art: ArtUniforms } };

let blank: DataTexture | null = null;
function blankTexture(): DataTexture {
  if (blank) return blank;
  blank = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  blank.colorSpace = SRGBColorSpace;
  blank.needsUpdate = true;
  return blank;
}

const PARS = /* glsl */ `
uniform sampler2D uArtMap;
uniform float uHasMap;
uniform float uShape;
uniform float uAspect;
uniform float uCorner;
uniform vec3 uFocus;
uniform float uVignette;
uniform float uBevel;
uniform float uInk;
uniform vec4 uFlash;
uniform float uDesaturate;
uniform vec3 uPlaceholder;
uniform float uFlipV;
// 0 at the centre, 1 at the window edge, > 1 outside.
float arcaneArtEdge( vec2 uv ) {
  vec2 p = uv - 0.5;
  if ( uShape > 0.5 && uShape < 1.5 ) return length( p ) * 2.0;
  vec2 s = vec2( uAspect, 1.0 ) * 0.5;
  vec2 q = p * vec2( uAspect, 1.0 );
  float r = uShape > 1.5 ? uCorner : 0.0;
  vec2 d = abs( q ) - ( s - r );
  float dist = length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) - r;
  return 1.0 + dist / min( s.x, s.y );
}`;

const BODY = /* glsl */ `
vec2 artFace = vec2( vUv.x, mix( vUv.y, 1.0 - vUv.y, uFlipV ) ); // v up = image up
float artEdge = arcaneArtEdge( artFace );
if ( artEdge > 1.0 ) discard;
float artZoom = max( uFocus.z, 1.0 );
vec2 artHalf = vec2( 0.5 / artZoom );
vec2 artCentre = clamp( uFocus.xy, artHalf, 1.0 - artHalf );
vec2 artUv = artCentre + ( artFace - 0.5 ) / artZoom;
vec3 artTexel = uHasMap > 0.5 ? texture2D( uArtMap, artUv ).rgb : uPlaceholder;
diffuseColor.rgb *= artTexel;
float artGrey = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( artGrey ), uDesaturate );
diffuseColor.rgb *= 1.0 - uVignette * smoothstep( 0.45, 1.0, artEdge );
diffuseColor.rgb *= 1.0 - uBevel * smoothstep( 0.86, 1.0, artEdge );
// Ink rim where the art meets its frame: ~1.5 px at any size, anti-aliased.
float artPx = max( fwidth( artEdge ), 1e-4 );
float artInkW = max( 1.6 * artPx, 0.012 );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.07, 0.04, 0.03 ), uInk * smoothstep( 1.0 - artInkW - artPx, 1.0 - artInkW, artEdge ) );
diffuseColor.rgb = mix( diffuseColor.rgb, uFlash.rgb, uFlash.a );
diffuseColor.rgb = min( diffuseColor.rgb, vec3( 1.0 ) );`;

export function createArtMaterial(opts: ArtMaterialOptions = {}): ArtMaterial {
  const material = new MeshBasicMaterial({ name: opts.name ?? 'art', color: 0xffffff, toneMapped: false }) as ArtMaterial;
  const focus = opts.focus ?? DEFAULT_FOCUS;
  const uniforms: ArtUniforms = {
    uArtMap: { value: opts.map ?? blankTexture() },
    uHasMap: { value: opts.map ? 1 : 0 },
    uShape: { value: SHAPES[opts.shape ?? 'circle'] },
    uAspect: { value: opts.aspect ?? 1 },
    uCorner: { value: opts.corner ?? 0.08 },
    uFocus: { value: new Vector3(focus.x, focus.y, focus.scale) },
    uVignette: { value: opts.vignette ?? 0.28 },
    uBevel: { value: opts.bevel ?? 0.35 },
    uInk: { value: opts.ink ?? 0.85 },
    uFlash: { value: new Vector4(1, 1, 1, 0) },
    uDesaturate: { value: 0 },
    uPlaceholder: { value: new Color(opts.placeholder ?? '#24184F') },
    uFlipV: { value: opts.uvOrigin === 'gltf' ? 1 : 0 },
  };
  material.userData.art = uniforms;
  material.defines = { USE_UV: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', BODY)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = 0.0;\n#endif');
  };
  material.customProgramCacheKey = () => 'arcane-art-v4';
  return material;
}

export function isArtMaterial(material: unknown): material is ArtMaterial {
  return material instanceof MeshBasicMaterial && Boolean((material.userData as { art?: unknown }).art);
}

/** Shows `texture` (or the placeholder colour when null). No recompile. */
export function setArtTexture(material: ArtMaterial, texture: Texture | null): void {
  const u = material.userData.art;
  u.uArtMap.value = texture ?? blankTexture();
  u.uHasMap.value = texture ? 1 : 0;
}

export function setArtFocus(material: ArtMaterial, focus: ArtFocus | null | undefined): void {
  const f = focus ?? DEFAULT_FOCUS;
  material.userData.art.uFocus.value.set(f.x, f.y, f.scale);
}

/** Hit flash: `amount` 0..1 of `color` over the art. */
export function setArtFlash(material: ArtMaterial, amount: number, color: ColorRepresentation = '#FFFFFF'): void {
  const c = new Color(color);
  material.userData.art.uFlash.value.set(c.r, c.g, c.b, Math.max(0, Math.min(1, amount)));
}

export function setArtDesaturate(material: ArtMaterial, amount: number): void {
  material.userData.art.uDesaturate.value = Math.max(0, Math.min(1, amount));
}
