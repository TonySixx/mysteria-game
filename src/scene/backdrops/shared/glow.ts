/**
 * Procedural glow textures and additive materials for backdrop light effects (crystal halo,
 * light pools, motes). Generated in code: no image requests, no DOM canvas.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  ShaderMaterial,
  type Texture,
} from 'three';
import type { BackdropUniforms } from './backdropMaterials';

let radial: DataTexture | null = null;

/** Soft radial falloff (white, alpha = falloff), 128². Shared, never disposed. */
export function radialGlowTexture(): Texture {
  if (radial) return radial;
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) * 2);
      const a = Math.pow(1 - r, 2.2) * (1 - r * r);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  radial = new DataTexture(data, n, n, RGBAFormat);
  radial.wrapS = radial.wrapT = ClampToEdgeWrapping;
  radial.magFilter = LinearFilter;
  radial.minFilter = LinearMipmapLinearFilter;
  radial.generateMipmaps = true;
  radial.needsUpdate = true;
  return radial;
}

/** Additive camera-facing glow (use on a plane inside a <Billboard>). */
export function glowMaterial(color: string, intensity: number, uniforms?: BackdropUniforms, pulse = 0, period = 3): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color).multiplyScalar(intensity) },
      uTime: uniforms?.uTime ?? { value: 0 },
      uMotion: uniforms?.uMotion ?? { value: 0 },
      uPulse: { value: pulse },
      uPeriod: { value: period },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uMotion; uniform float uPulse; uniform float uPeriod;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float a = pow(max(1.0 - r, 0.0), 2.2) * (1.0 - r * r * 0.5);
        float p = 1.0 + uPulse * sin(6.2831 * uTime * uMotion / uPeriod);
        gl_FragColor = vec4(uColor * a * p, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
}

/** Additive ring band (glowing circle on the floor, swirl streaks): UV.x along, UV.y across. */
export function streakMaterial(color: string, intensity: number, uniforms: BackdropUniforms, speed = 0.15, segments = 1): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color).multiplyScalar(intensity) },
      uTime: uniforms.uTime,
      uMotion: uniforms.uMotion,
      uSpeed: { value: speed },
      uSegments: { value: segments },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uMotion; uniform float uSpeed; uniform float uSegments;
      varying vec2 vUv;
      void main() {
        float along = fract(vUv.x * uSegments - uTime * uSpeed * uMotion);
        float head = pow(along, 2.5);                 // bright head, fading tail
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float a = head * smoothstep(0.0, 1.0, across);
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: true,
  });
}

/** Flat arc ribbon in the XY plane (radius, width in m; angles in rad); UV.x runs along the arc. */
export function arcRibbonGeometry(radius: number, width: number, start: number, length: number, segments = 64): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = start + length * t;
    const c = Math.cos(a);
    const s = Math.sin(a);
    pos.push(c * (radius - width / 2), s * (radius - width / 2), 0, c * (radius + width / 2), s * (radius + width / 2), 0);
    uv.push(t, 0, t, 1);
    if (i < segments) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}

/** Additive band glow for ribbons (UV.y across): even along the band, soft at both edges. */
export function bandGlowMaterial(color: string, intensity: number, uniforms: BackdropUniforms, pulse = 0.15, period = 4): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color).multiplyScalar(intensity) },
      uTime: uniforms.uTime,
      uMotion: uniforms.uMotion,
      uPulse: { value: pulse },
      uPeriod: { value: period },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uTime; uniform float uMotion; uniform float uPulse; uniform float uPeriod;
      varying vec2 vUv;
      void main() {
        float a = pow(sin(3.14159 * vUv.y), 1.6);
        float p = 1.0 + uPulse * sin(6.2831 * (uTime * uMotion / uPeriod + vUv.x * 2.0));
        gl_FragColor = vec4(uColor * a * p, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
}
