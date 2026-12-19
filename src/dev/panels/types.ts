import type { ComponentType } from 'react';
import type { MatchController } from '../../match/MatchController';

/**
 * Dev panel registry contract (owner: WP-BOARD). One file per panel, `src/dev/panels/<id>.tsx`,
 * whose DEFAULT export is a `DevPanel` (use `definePanel`). The playground discovers them with
 * `import.meta.glob('../panels/*.tsx')`, so adding a panel edits no shared list. Only `*.tsx`
 * files are picked up; helpers can sit alongside as `.ts`. Sandbox builds only (dev/ never ships).
 *
 * `?v2=1&dev=playground&panels=perf,audio` opens those panels on load.
 */
export interface DevPanelProps {
  /** Controller of the running playground session; null between sessions. */
  controller: MatchController | null;
}

export interface DevPanel {
  /** Unique id; also the key in the `panels=` URL parameter. */
  id: string;
  title: string;
  /** Order in the side column, lower first (default 100). */
  order?: number;
  /** Open when the playground loads (default false). */
  defaultOpen?: boolean;
  /** DOM content, rendered in the playground side column. */
  Component: ComponentType<DevPanelProps>;
  /**
   * Optional part rendered INSIDE the R3F <Canvas> (useFrame / useThree allowed): 3D helpers or
   * samplers that return null. Talk to `Component` through your own store.
   */
  CanvasProbe?: ComponentType<DevPanelProps>;
}

export function definePanel(panel: DevPanel): DevPanel {
  return panel;
}
