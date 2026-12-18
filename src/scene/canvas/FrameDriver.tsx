import { useFrame } from '@react-three/fiber';

/**
 * Calls `onFrame(realDeltaSeconds)` once per rendered frame, before scene objects update
 * (negative priority would take over rendering, so it runs at 0 and is mounted first).
 * The match screen passes `controller.tick` here: the director advances with the render loop.
 */
export function FrameDriver({ onFrame }: { onFrame: (dt: number) => void }) {
  useFrame((_, dt) => onFrame(dt));
  return null;
}
