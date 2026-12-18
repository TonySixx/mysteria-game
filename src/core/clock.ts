/**
 * Game time for everything that animates in a match (director, tokens, VFX, numbers).
 *
 * The render loop calls `advance(realDt)` once per frame; consumers read `delta` (scaled
 * seconds this frame) and `time` (scaled seconds since start). Hit-stop and slow motion
 * change the scale for a while without anyone having to know about each other.
 * Real seconds are clamped so a long frame (tab switch, GC pause) never teleports animations.
 */
export class GameClock {
  /** Scaled seconds since creation. */
  time = 0;
  /** Scaled seconds of the last frame. */
  delta = 0;
  /** Unscaled seconds of the last frame (UI, camera smoothing). */
  realDelta = 0;

  private holds: Array<{ scale: number; remaining: number }> = [];
  private baseScale = 1;

  constructor(private readonly maxRealDelta = 0.1) {}

  /** Freeze-frame for `ms` real milliseconds (impact feel). */
  hitStop(ms: number, scale = 0.02): void {
    this.holds.push({ scale, remaining: ms / 1000 });
  }

  /** Slow motion for `ms` real milliseconds (legendary summon). */
  slowMotion(ms: number, scale = 0.35): void {
    this.holds.push({ scale, remaining: ms / 1000 });
  }

  /** Global multiplier (pause = 0). */
  setBaseScale(scale: number): void {
    this.baseScale = Math.max(0, scale);
  }

  get scale(): number {
    let scale = this.baseScale;
    for (const hold of this.holds) scale = Math.min(scale, hold.scale);
    return scale;
  }

  advance(realDt: number): number {
    const dt = Math.min(Math.max(realDt, 0), this.maxRealDelta);
    const scale = this.scale;
    this.realDelta = dt;
    this.delta = dt * scale;
    this.time += this.delta;
    for (const hold of this.holds) hold.remaining -= dt;
    this.holds = this.holds.filter((hold) => hold.remaining > 0);
    return this.delta;
  }

  /** Drops hit-stops and slow motion (skip / catch-up). */
  clearHolds(): void {
    this.holds = [];
  }
}
