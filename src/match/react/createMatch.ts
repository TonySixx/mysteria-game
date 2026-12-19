import { effectTiming } from '../../vfx/registry';
import { MatchController, type MatchControllerOptions } from '../MatchController';

/**
 * Creates the match controller for the app: the plain `MatchController` with the VFX registry's
 * effect timings injected (the match layer itself never imports the registry, review L1).
 */
export function createMatchController(opts: Omit<MatchControllerOptions, 'effectTiming'>): MatchController {
  return new MatchController({ ...opts, effectTiming });
}
