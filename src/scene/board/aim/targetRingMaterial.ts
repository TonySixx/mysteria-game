/**
 * Valid-target ring (TARGETING-PROPOSAL §6.2): enemy = red-orange ring with crosshair ticks,
 * friendly = gold ring with plus marks. Shape carries the meaning, colour only reinforces it
 * (colour-blind safe). `uHot` = the aim is on this target (ring tightens and brightens).
 */
import { AdditiveBlending, Color, ShaderMaterial } from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uHot;
  uniform float uKind; // 0 enemy (crosshair), 1 friendly (plus)
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
    float R = mix(0.86 + pulse * 0.04, 0.8, uHot);
    float ring = smoothstep(0.035 + uHot * 0.015, 0.0, abs(r - R));
    float outer = smoothstep(0.02, 0.0, abs(r - (R + 0.1))) * 0.55;
    // rotating dashes on the outer ring
    float dash = step(0.5, fract((a + uTime * (0.6 + uHot)) / 6.2831853 * 16.0)) * outer;
    // 4 marks at the cardinal points
    vec2 q = abs(p);
    float marks = 0.0;
    if (uKind < 0.5) {
      // crosshair ticks pointing inward
      float tickX = smoothstep(0.03, 0.0, q.y) * step(R - 0.2, q.x) * step(q.x, R + 0.14);
      float tickY = smoothstep(0.03, 0.0, q.x) * step(R - 0.2, q.y) * step(q.y, R + 0.14);
      marks = max(tickX, tickY);
    } else {
      // plus signs on the ring
      float plus = 0.0;
      for (int i = 0; i < 4; i++) {
        float ang = float(i) * 1.5707963;
        vec2 c = vec2(cos(ang), sin(ang)) * (R + 0.07);
        vec2 d = abs(p - c);
        plus = max(plus, max(step(d.x, 0.09) * step(d.y, 0.025), step(d.y, 0.09) * step(d.x, 0.025)));
      }
      marks = plus;
    }
    float fill = smoothstep(R, R * 0.4, r) * (0.06 + uHot * 0.12);
    float v = ring * (0.9 + uHot * 0.8) + dash + marks * (0.9 + uHot * 0.5) + fill;
    vec3 col = mix(uColor, vec3(1.0), ring * uHot * 0.4);
    gl_FragColor = vec4(col * v * uOpacity, 1.0);
  }
`;

export interface TargetRingUniforms {
  [key: string]: { value: unknown };
  uColor: { value: Color };
  uTime: { value: number };
  uHot: { value: number };
  uKind: { value: number };
  uOpacity: { value: number };
}

export type TargetRingMaterial = ShaderMaterial & { uniforms: TargetRingUniforms };

export function createTargetRingMaterial(): TargetRingMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color('#FF6A3D') },
      uTime: { value: 0 },
      uHot: { value: 0 },
      uKind: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    toneMapped: false,
  }) as TargetRingMaterial;
}
