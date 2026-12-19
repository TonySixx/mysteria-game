import { PerfProbe, PerfReadout } from './perf/PerfPanel';
import { definePanel } from './types';

/** Draw calls / triangles / memory of the whole frame (review M7: report at 7 v 7 with the hand). */
export default definePanel({
  id: 'perf',
  title: 'Perf',
  order: 50,
  Component: PerfReadout,
  CanvasProbe: PerfProbe,
});
