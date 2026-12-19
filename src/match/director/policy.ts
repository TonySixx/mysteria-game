/**
 * How fast the director plays and when it gives up and skips.
 * The defaults keep a normal turn at 1× and make a long backlog (opponent chain, reconnect,
 * slow device) catch up instead of falling ever further behind the server.
 */
export interface PlaybackPolicy {
  /** Speed when nothing special applies. */
  baseRate: number;
  /** Speed while the player holds "hurry" (Space / click-and-hold during the opponent's turn). */
  hurryRate: number;
  /** Multiplier when reduced motion is on (shorter, never skipped). */
  reducedMotionRate: number;
  /**
   * Speed by backlog: the highest entry whose `minActions` ≤ queued actions wins. Actions = root
   * events waiting (a played card, an attack, a turn…), or a sixth of the queued events when that
   * is more, so one long chain alone never speeds itself up but a pile of actions does.
   */
  backlog: ReadonlyArray<{ minActions: number; rate: number }>;
  /** With at least this many queued events, skip straight to the latest state. */
  skipBacklogEvents: number;
  /** After the tab was hidden this long (ms) with work queued, skip instead of replaying. */
  skipAfterHiddenMs: number;
  /** Largest dt (s) one tick may advance; protects against huge frame gaps. */
  maxTickSeconds: number;
}

export const DEFAULT_POLICY: PlaybackPolicy = {
  baseRate: 1,
  hurryRate: 2.5,
  reducedMotionRate: 1.25,
  backlog: [
    { minActions: 0, rate: 1 },
    { minActions: 3, rate: 1.25 },
    { minActions: 5, rate: 1.6 },
    { minActions: 8, rate: 2.5 },
  ],
  skipBacklogEvents: 80,
  skipAfterHiddenMs: 2000,
  maxTickSeconds: 0.25,
};

export function playbackRate(policy: PlaybackPolicy, queuedActions: number, hurry: boolean, reducedMotion: boolean): number {
  let rate = policy.baseRate;
  for (const step of policy.backlog) if (queuedActions >= step.minActions) rate = Math.max(rate, step.rate);
  if (hurry) rate = Math.max(rate, policy.hurryRate);
  if (reducedMotion) rate *= policy.reducedMotionRate;
  return rate;
}
