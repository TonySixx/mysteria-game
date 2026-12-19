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
    if (!Number.isFinite(ms) || !Number.isFinite(scale) || ms <= 0) return;
    this.holds.push({ scale, remaining: ms / 1000 });
  }

  /** Slow motion for `ms` real milliseconds (legendary summon). */
  slowMotion(ms: number, scale = 0.35): void {
    if (!Number.isFinite(ms) || !Number.isFinite(scale) || ms <= 0) return;
    this.holds.push({ scale, remaining: ms / 1000 });
  }

  /** Global multiplier (pause = 0). */
  setBaseScale(scale: number): void {
    this.baseScale = Number.isFinite(scale) ? Math.max(0, scale) : 1;
  }

  get scale(): number {
    let scale = this.baseScale;
    for (const hold of this.holds) scale = Math.min(scale, hold.scale);
    return scale;
  }

  advance(realDt: number): number {
    // A NaN / infinite dt (broken timer) counts as no time, so it can never poison the clock (L3).
    const dt = Number.isFinite(realDt) ? Math.min(Math.max(realDt, 0), this.maxRealDelta) : 0;
    const scale = this.scale;
    this.realDelta = dt;
    this.delta = dt * scale;
    this.time += this.delta;
    for (const hold of this.holds) hold.remaining -= dt;
    this.holds = this.holds.filter((hold) => hold.remaining > 0);
    return this.delta;
  }

  /**
   * Real seconds until `clockSeconds` of game time will have passed, given the hit-stops and
   * slow motion active now (pure; assumes no new holds). Lets audio pre-roll a sound so it lands
   * on an impact that is due in game time. Infinity while paused (base scale 0).
   */
  realSecondsUntil(clockSeconds: number): number {
    if (clockSeconds <= 0) return 0;
    if (this.baseScale <= 0) return Number.POSITIVE_INFINITY;
    const holds = this.holds.map((h) => ({ ...h })).filter((h) => h.remaining > 0);
    let left = clockSeconds;
    let real = 0;
    while (left > 1e-9) {
      let scale = this.baseScale;
      for (const h of holds) scale = Math.min(scale, h.scale);
      const nextChange = holds.length > 0 ? Math.min(...holds.map((h) => h.remaining)) : Number.POSITIVE_INFINITY;
      if (scale <= 0 && !Number.isFinite(nextChange)) return Number.POSITIVE_INFINITY;
      const needed = scale > 0 ? left / scale : Number.POSITIVE_INFINITY;
      if (needed <= nextChange) return real + needed;
      real += nextChange;
      left -= nextChange * scale;
      for (const h of holds) h.remaining -= nextChange;
      for (let i = holds.length - 1; i >= 0; i -= 1) if (holds[i].remaining <= 1e-9) holds.splice(i, 1);
    }
    return real;
  }

  /** Drops hit-stops and slow motion (skip / catch-up). */
  clearHolds(): void {
    this.holds = [];
  }
}
