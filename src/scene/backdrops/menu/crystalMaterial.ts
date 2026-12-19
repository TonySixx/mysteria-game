import { Color, ShaderMaterial } from 'three';
import type { BackdropUniforms } from '../shared/backdropMaterials';

export interface CrystalLook {
  deep: string;
  mid: string;
  bright: string;
  /** Half the crystal height in local units (gradient along local Y). */
  halfHeight: number;
  /** Overall brightness (values above 1 bloom). */
  intensity: number;
}

/**
 * The hovering arcane crystal: faceted (flat normals from the GLB), deep teal in the shadowed
 * facets, bright cyan-white on lit facets and rims, inner energy bands drifting upward and a
 * slow pulse. Opaque, not tone-mapped (colours authored in display range).
 */
export function crystalMaterial(uniforms: BackdropUniforms, look: CrystalLook): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uMotion: uniforms.uMotion,
      uDeep: { value: new Color(look.deep) },
      uMid: { value: new Color(look.mid) },
      uBright: { value: new Color(look.bright) },
      uHalf: { value: look.halfHeight },
      uIntensity: { value: look.intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec3 vLocal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vLocal = position;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uMotion; uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uBright;
      uniform float uHalf; uniform float uIntensity;
      varying vec3 vN; varying vec3 vV; varying vec3 vLocal;
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(vV);
        float t = uTime * uMotion;
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        vec3 L = normalize(vec3(-0.55, 0.65, 0.55));
        float facet = dot(N, L) * 0.5 + 0.5;
        float h = clamp(vLocal.y / uHalf, -1.0, 1.0);
        vec3 col = mix(uDeep, uMid, smoothstep(0.15, 0.95, facet));
        // glassy rims and a hot core toward the lower middle (the glow pool below)
        col += uBright * (pow(1.0 - ndv, 4.0) * 0.55 + pow(facet, 10.0) * 0.45);
        col *= 0.78 + 0.32 * (1.0 - abs(h + 0.15));
        // inner energy bands drifting upward
        float band = sin(vLocal.y * 2.4 - t * 1.1 + vLocal.x * 1.7 + vLocal.z * 1.3);
        col += uMid * smoothstep(0.75, 1.0, band) * 0.35;
        float pulse = 1.0 + 0.12 * sin(t * 1.9);
        gl_FragColor = vec4(col * uIntensity * pulse, 1.0);
        #include <colorspace_fragment>
      }`,
    // authored in display range so the teal stays saturated (ACES would wash it to white)
    toneMapped: false,
  });
}
