import { PaintedSanctum } from './menu/PaintedSanctum';

/**
 * Menu backdrop entry for the shell (`app/scene/SceneCanvas.tsx` finds it by glob and fades it
 * in over the painted DOM backdrop after first paint; not on the `low` tier).
 */
export default function MenuBackdrop() {
  return <PaintedSanctum />;
}
