import { useFrame } from '@react-three/fiber';

/** Anything that runs a fallback ticker while no render loop drives it (MatchController, B6). */
export interface FrameDriven {
  markFrameDriven?: () => void;
}

/**
 * Calls `onFrame(realDeltaSeconds)` once per rendered frame, before scene objects update
 * (negative priority would take over rendering, so it runs at 0 and is mounted first).
 * The match screen passes `controller.tick` here: the director advances with the render loop.
 *
 * Pass the controller as `driven` too: every frame it is told the render loop is alive
 * (`markFrameDriven()`), so its ~30 Hz fallback ticker (hidden tab, lost context) stays idle.
 */
export function FrameDriver({ onFrame, driven }: { onFrame: (dt: number) => void; driven?: FrameDriven | null }) {
  useFrame((_, dt) => {
    driven?.markFrameDriven?.();
    onFrame(dt);
  });
  return null;
}
