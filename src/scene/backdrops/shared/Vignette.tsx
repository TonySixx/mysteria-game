import { useEffect, useMemo } from 'react';
import { CustomBlending, DstColorFactor, ShaderMaterial, Vector2, ZeroFactor } from 'three';

export interface VignetteProps {
  /** Screen-space centre of the bright area (0..1, origin bottom-left). */
  center?: readonly [number, number];
  /** Darkening at the corners (0..1). */
  strength?: number;
  /** Extra darkening toward the bottom edge (foreground shadow), 0..1. */
  bottom?: number;
  /** Extra darkening toward the left edge (behind the menu panel), 0..1. */
  left?: number;
}

/**
 * Painterly vignette of a backdrop: a full-screen multiply pass drawn last (no post-processing
 * needed). Darkens the corners, the foreground and, for the menu, the side the UI panel sits on.
 */
export function Vignette({ center = [0.6, 0.55], strength = 0.5, bottom = 0.35, left = 0.0 }: VignetteProps) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uCenter: { value: new Vector2(center[0], center[1]) },
          uStrength: { value: strength },
          uBottom: { value: bottom },
          uLeft: { value: left },
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec2 uCenter; uniform float uStrength; uniform float uBottom; uniform float uLeft;
          varying vec2 vUv;
          void main() {
            vec2 d = (vUv - uCenter) * vec2(1.25, 1.0);
            float v = 1.0 - uStrength * smoothstep(0.35, 0.95, length(d));
            v *= 1.0 - uBottom * smoothstep(0.32, 0.0, vUv.y);
            v *= 1.0 - uLeft * smoothstep(0.45, 0.0, vUv.x);
            gl_FragColor = vec4(vec3(v), 1.0);
          }`,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: ZeroFactor,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        toneMapped: false,
      }),
    [center, strength, bottom, left],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh renderOrder={1000} frustumCulled={false} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
