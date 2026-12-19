import { useMatch } from '../../match/react/matchContext';
import { VfxStage, type VfxStageProps } from './VfxStage';

/**
 * The match's VFX: `VfxStage` bound to the running match's cue bus and clock. Mount once inside
 * the match scene. Screens without a match (menus, gallery) use `VfxStage` directly.
 */
export function VfxLayer(props: Omit<VfxStageProps, 'cues' | 'clock' | 'reducedMotion' | 'colorBlind'> & Partial<Pick<VfxStageProps, 'reducedMotion' | 'colorBlind'>>) {
  const controller = useMatch();
  // TODO(WP-BOARD): make both required once PlaceholderMatchScene passes them (review L7).
  return <VfxStage cues={controller.cues} clock={controller.clock} {...props} reducedMotion={props.reducedMotion ?? false} colorBlind={props.colorBlind ?? false} />;
}
