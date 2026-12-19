import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { ShaderMaterial, TextureLoader, Vector2 } from 'three';
import { markSrgb, setUniform, setVec2Uniform } from './backdropRuntime';
import { coverScale } from './framing';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0); // far plane, full screen
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uScale;
uniform vec2 uAnchor;
uniform vec2 uOffset;
uniform float uTime;
uniform float uTwinkle;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 uv = uAnchor + (vUv - uAnchor) * uScale + uOffset;
  // mirrored repeat past the plate edges (ultra-wide, parallax overscan)
  uv = 1.0 - abs(1.0 - mod(uv, 2.0));
  vec3 col = texture2D(uMap, uv).rgb;
  // star twinkle: brighten isolated bright texels a little over time
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  float star = smoothstep(0.55, 0.9, l) * uTwinkle;
  float tw = 0.5 + 0.5 * sin(uTime * (1.5 + 3.0 * hash(floor(uv * 400.0))) + 6.2831 * hash(floor(uv * 400.0) + 7.0));
  col *= 1.0 + star * 0.35 * (tw - 0.5);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export interface SkyPlateProps {
  url: string;
  /** Aspect the plate was painted for. */
  plateAspect: number;
  /** Plate UV (origin bottom-left) kept fixed when cover-fitting: the shot's focus / horizon. */
  anchor: readonly [number, number];
  /** Parallax offset source, in plate UV per unit of `parallax` (set each frame by the scene). */
  parallax?: { current: [number, number] };
  /** Vertical fov of the shot (degrees): converts the camera's look offset into plate UV. */
  fov?: number;
  animate?: boolean;
}

/**
 * Painted sky drawn as a full-screen quad at the far plane (behind everything, no depth
 * writes), cover-fitted to the viewport with mirrored repeat beyond the plate. Shown exactly
 * as painted (no tone mapping), like `M_Unlit`.
 */
export function SkyPlate({ url, plateAspect, anchor, parallax, fov = 40, animate = true }: SkyPlateProps) {
  const texture = useLoader(TextureLoader, url);
  const size = useThree((s) => s.size);
  const material = useMemo(() => {
    return new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uMap: { value: markSrgb(texture) },
        uScale: { value: new Vector2(1, 1) },
        uAnchor: { value: new Vector2(anchor[0], anchor[1]) },
        uOffset: { value: new Vector2() },
        uTime: { value: 0 },
        uTwinkle: { value: animate ? 1 : 0 },
      },
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
  }, [texture, anchor, animate]);

  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const [sx, sy] = coverScale(plateAspect, size.width / Math.max(1, size.height));
    // 3 % overscan so pointer parallax never reaches the mirrored edge
    setVec2Uniform(material.uniforms.uScale, sx * 0.97, sy * 0.97);
  }, [material, plateAspect, size.width, size.height]);

  useFrame((state) => {
    setUniform(material.uniforms.uTime, animate ? state.clock.elapsedTime : 0);
    if (parallax) {
      // a look offset of tan(a) turns the sky by a: in plate units that is a / (2·tan(fov/2))
      const span = 2 * Math.tan(((fov * Math.PI) / 180) / 2);
      const aspect = state.size.width / Math.max(1, state.size.height);
      setVec2Uniform(material.uniforms.uOffset, parallax.current[0] / (span * aspect), parallax.current[1] / span);
    }
  });

  return (
    <mesh renderOrder={-1000} frustumCulled={false} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
