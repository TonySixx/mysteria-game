/**
 * Render statistics of the ONE canvas for `?perf=1` (dev builds): the overlay and
 * `window.__mysteriaPerf`, which the shot tool and team scripts read. Pure helpers here (tested);
 * the probe that feeds them is `PerfProbe.tsx`.
 */

export interface PassStats {
  /** Draw calls. */
  calls: number;
  /** Triangles; null when a draw reported a non-finite count (e.g. instanceCount Infinity). */
  triangles: number | null;
  points: number;
  lines: number;
}

export interface PerfSnapshot {
  /** Active quality tier. */
  tier: string;
  /** Post-processing composer active (scene pass and totals differ). */
  composer: boolean;
  /** The main scene's render (what content costs). */
  scene: PassStats;
  /** Everything drawn in the frame (scene + post passes). */
  total: PassStats;
  geometries: number;
  textures: number;
  programs: number;
  /** Frame time over the last second: mean, and the slowest 1 % (the "1 % low"). */
  frameMs: number;
  frameMsP99: number;
  fps: number;
  fps1Low: number;
  /** JS work per frame (useFrame callbacks + draw submission), ms. */
  cpuMs: number;
  frames: number;
  /** Drawing buffer in device px and the DPR. */
  width: number;
  height: number;
  dpr: number;
  /** performance.now() of this snapshot. */
  at: number;
}

/** Adds the counters of one renderer.render() (`renderer.info.render` before → after). */
export function addPass(into: PassStats, before: PassStats, after: PassStats): void {
  into.calls += after.calls - before.calls;
  into.points += after.points - before.points;
  into.lines += after.lines - before.lines;
  if (into.triangles === null || before.triangles === null || after.triangles === null) into.triangles = null;
  else into.triangles += after.triangles - before.triangles;
}

/** Snapshot of `renderer.info.render`, with a non-finite triangle count as null. */
export function readRenderInfo(render: { calls: number; triangles: number; points: number; lines: number }): PassStats {
  return {
    calls: render.calls,
    triangles: Number.isFinite(render.triangles) ? render.triangles : null,
    points: render.points,
    lines: render.lines,
  };
}

export const emptyPass = (): PassStats => ({ calls: 0, triangles: 0, points: 0, lines: 0 });

/** Mean and 99th-percentile frame time (ms) of a window of frame durations. */
export function frameTimes(durationsMs: readonly number[]): { mean: number; p99: number } {
  if (durationsMs.length === 0) return { mean: 0, p99: 0 };
  const sorted = [...durationsMs].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  const p99 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  return { mean, p99 };
}

/** Is the perf overlay requested (`?perf=1`)? */
export function perfRequested(search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  return new URLSearchParams(search).get('perf') === '1';
}

declare global {
  interface Window {
    /** `?perf=1` (dev builds): render statistics, updated once per second. */
    __mysteriaPerf?: PerfSnapshot;
  }
}
