import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, Color, ShaderMaterial, type Mesh } from 'three';
import { fullInteraction } from '../../../match/interaction/machine';
import { useMatch } from '../../../match/react/matchContext';
import { BOARD } from '../../layout/dimensions';
import { flatQuadGeometry } from '../shared/geometry';
import { damp } from '../shared/springs';

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uAmount;
  uniform float uTime;
  uniform vec2 uHalf;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0 * uHalf;
    vec2 q = abs(p) - uHalf + 0.6;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.6;
    float edge = smoothstep(-0.9, 0.0, d) * smoothstep(0.08, -0.05, d);
    float fill = smoothstep(0.0, -2.5, d) * 0.12;
    float pulse = 0.85 + 0.15 * sin(uTime * 4.0);
    gl_FragColor = vec4(uColor * (edge * 0.75 + fill) * uAmount * pulse, 1.0);
  }
`;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Drop zone of an untargeted spell or secret dragged out of the hand: the table lights up teal
 * (brighter once the card is over it, where a release casts it).
 */
export function DropGlow() {
  const controller = useMatch();
  const mesh = useRef<Mesh>(null);
  const amount = useRef(0);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uColor: { value: new Color('#2EE6D6') },
          uAmount: { value: 0 },
          uTime: { value: 0 },
          uHalf: { value: [BOARD.halfWidth, BOARD.halfDepth] },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((state) => {
    const m = mesh.current;
    if (!m) return;
    const i = fullInteraction(controller.store.getState().interaction);
    const casting = i.mode === 'card' && i.phase === 'place' && i.cardType !== 'unit' && !i.armed;
    const target = casting ? (i.overBoard ? 1 : 0.4) : 0;
    amount.current = damp(amount.current, target, 10, Math.min(controller.clock.realDelta, 0.1));
    m.visible = amount.current > 0.01;
    const u = (m.material as ShaderMaterial).uniforms;
    u.uAmount.value = amount.current;
    u.uTime.value = state.clock.elapsedTime;
  });
  return <mesh ref={mesh} geometry={flatQuadGeometry(1)} material={material} scale={[BOARD.halfWidth * 2, 1, BOARD.halfDepth * 2]} position-y={0.02} renderOrder={12} visible={false} />;
}
