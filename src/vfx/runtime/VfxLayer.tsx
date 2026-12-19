import { useMatch } from '../../match/react/matchContext';
import { VfxStage, type VfxStageProps } from './VfxStage';

/**
 * The match's VFX: `VfxStage` bound to the running match's cue bus and clock. Mount once inside
 * the match scene. Screens without a match (menus, gallery) use `VfxStage` directly.
 */
export function VfxLayer(props: Omit<VfxStageProps, 'cues' | 'clock'>) {
  const controller = useMatch();
  return <VfxStage cues={controller.cues} clock={controller.clock} {...props} />;
}
