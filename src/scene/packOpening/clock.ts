/**
 * Screenshot clock of the pack-opening scene: the dev tool (`?v2=1&dev=store&t=5.4`) pins the
 * scene's timeline to one moment so frames can be compared; `null` lets it run. Never set in the app.
 */
let pinned: number | null = null;

export function setPinnedSceneTime(seconds: number | null): void {
  pinned = seconds !== null && Number.isFinite(seconds) ? Math.max(0, seconds) : null;
}

export function pinnedSceneTime(): number | null {
  return pinned;
}
