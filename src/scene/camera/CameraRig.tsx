import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import type { CueBus } from '../../match/cues';
import { useQuality } from '../../quality/qualityStore';
import { computeFraming } from './framing';

const SHAKE = { light: 0.06, medium: 0.14, heavy: 0.28 } as const;

/**
 * Frames the battlefield for the current aspect ratio (framing.ts) and plays camera shake
 * from `camera.shake` cues. Shake respects the quality tier and reduced motion (caller
 * passes `reducedMotion`).
 */
export function CameraRig({ cues, reducedMotion = false }: { cues?: CueBus; reducedMotion?: boolean }) {
  const size = useThree((s) => s.size);
  const shakeEnabled = useQuality((s) => s.settings.screenShake) && !reducedMotion;
  const trauma = useRef(0);
  const framing = useMemo(() => computeFraming(size.width / Math.max(1, size.height)), [size.width, size.height]);
  const applied = useRef<typeof framing | null>(null);
  const base = useRef({ position: new Vector3(), target: new Vector3() });

  useEffect(() => {
    if (!cues || !shakeEnabled) return;
    return cues.on('camera.shake', ({ level }) => {
      trauma.current = Math.min(1, trauma.current + SHAKE[level] * 2.5);
    });
  }, [cues, shakeEnabled]);

  useFrame((state, dt) => {
    const cam = state.camera;
    const b = base.current;
    if (applied.current !== framing) {
      applied.current = framing;
      b.position.set(...framing.position);
      b.target.set(...framing.target);
      if (cam instanceof PerspectiveCamera) {
        cam.fov = framing.fov;
        cam.updateProjectionMatrix();
      }
      cam.position.copy(b.position);
      cam.lookAt(b.target);
    }
    if (trauma.current <= 0) return;
    trauma.current = Math.max(0, trauma.current - dt * 1.8);
    const amount = trauma.current * trauma.current * 0.35;
    const t = state.clock.elapsedTime * 40;
    cam.position.set(
      b.position.x + Math.sin(t * 1.1) * amount,
      b.position.y + Math.sin(t * 1.7 + 1) * amount * 0.5,
      b.position.z + Math.cos(t * 1.3) * amount,
    );
    cam.lookAt(b.target);
    if (trauma.current === 0) cam.position.copy(b.position);
  });

  return null;
}
