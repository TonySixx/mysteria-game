/**
 * Small feedback helpers shared by the deck screens: reduced motion (the shell writes
 * `html[data-motion=reduce]` from the player's setting and the OS preference), screen sounds,
 * and the "blocked" nudge (shake + reason) state.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { audio, type SoundId } from '../../../audio';

export function reducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduce';
}

/** Plays a screen sound; never throws (audio may be locked or not booted in tests). */
export function sfx(id: SoundId): void {
  try {
    audio().play(id);
  } catch {
    // sound is decoration
  }
}

export interface Nudge {
  key: string;
  reason: string;
  /** Increments so the same tile can shake twice in a row. */
  seq: number;
}

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-6px) rotate(-1deg)' },
  { transform: 'translateX(5px) rotate(0.8deg)' },
  { transform: 'translateX(-3px)' },
  { transform: 'translateX(2px)' },
  { transform: 'translateX(0)' },
];

/** Shakes an element once (skipped under reduced motion; the reason text still shows). */
export function shake(el: Element | null | undefined): void {
  if (!el || reducedMotion() || typeof (el as HTMLElement).animate !== 'function') return;
  (el as HTMLElement).animate(SHAKE, { duration: 360, easing: 'ease-out' });
}

/** Shakes `ref` whenever `seq` changes to a number. */
export function useShake(ref: { current: Element | null }, seq: number | null | undefined): void {
  useEffect(() => {
    if (seq) shake(ref.current);
  }, [ref, seq]);
}

/** "You can't do that" feedback: which element shakes and the sentence that says why. */
export function useNudge(duration = 1800): [Nudge | null, (key: string, reason: string) => void, () => void] {
  const [nudge, setNudge] = useState<Nudge | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setNudge(null);
  }, []);
  const show = useCallback(
    (key: string, reason: string) => {
      if (timer.current) clearTimeout(timer.current);
      seq.current += 1;
      setNudge({ key, reason, seq: seq.current });
      sfx('ui.invalid');
      timer.current = setTimeout(() => setNudge(null), duration);
    },
    [duration],
  );
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return [nudge, show, clear];
}
