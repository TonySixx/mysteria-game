/**
 * Toon look (style bible §1.4): 3-band ramp, owner-coloured fresnel rim, coloured inverted-hull
 * outlines on tokens/cards/heroes only. All 3D packages build materials through these
 * factories (or `materialForSlot` for GLB material slots) so the look stays consistent and
 * quality tiers can switch features centrally.
 */
import {
  BackSide,
  Color,
  DataTexture,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  ShaderMaterial,
  type ColorRepresentation,
  type Texture,
} from 'three';

let gradient: DataTexture | null = null;

/** Shared 3-band ramp (shadow / mid / lit). */
export function toonGradient(): DataTexture {
  if (gradient) return gradient;
  const data = new Uint8Array([70, 160, 255]);
  gradient = new DataTexture(data, data.length, 1, RedFormat);
  gradient.minFilter = NearestFilter;
  gradient.magFilter = NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

export interface ToonOptions {
  color?: ColorRepresentation;
  map?: Texture | null;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
  /** Fresnel rim colour (owner colour on tokens). Null = no rim. */
  rim?: ColorRepresentation | null;
  rimStrength?: number;
}

/** MeshToonMaterial + fresnel rim injected into the fragment shader. */
export function createToonMaterial(opts: ToonOptions = {}): MeshToonMaterial {
  const material = new MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    map: opts.map ?? null,
    gradientMap: toonGradient(),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
  });
  if (opts.rim !== null && opts.rim !== undefined) {
    const rimColor = { value: new Color(opts.rim) };
    const rimStrength = { value: opts.rimStrength ?? 0.6 };
    material.userData.rimColor = rimColor;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uRimColor = rimColor;
      shader.uniforms.uRimStrength = rimStrength;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
        .replace(
          '#include <opaque_fragment>',
          'float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);\n' +
            'outgoingLight += uRimColor * rimF * uRimStrength;\n#include <opaque_fragment>',
        );
    };
    material.customProgramCacheKey = () => 'toon-rim';
  }
  return material;
}

/** Inverted-hull outline: render the mesh again, back faces only, pushed out along normals. */
export function createOutlineMaterial(color: ColorRepresentation = '#1A1240', thickness = 0.035): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    uniforms: { uColor: { value: new Color(color) }, uThickness: { value: thickness } },
    vertexShader: /* glsl */ `
      uniform float uThickness;
      void main() {
        vec3 p = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }`,
  });
}
