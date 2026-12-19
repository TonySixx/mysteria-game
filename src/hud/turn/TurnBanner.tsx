import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Side } from '../../domain/types';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { useHud } from '../hudContext';
import { plainName, TURN_TEXT } from '../text';
import styles from './TurnBanner.module.css';

interface Shown {
  key: number;
  kind: 'turn' | 'first';
  side: Side;
  /** Seconds on screen. */
  seconds: number;
}

/** The banner rides the line between the two rows (midpoint of the heroes on screen). */
function useCentreLine(ref: RefObject<HTMLDivElement | null>, shown: Shown | null): void {
  const { tracker } = useHud();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !shown) return;
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    if (tracker.locate('hero:self', a) && tracker.locate('hero:opponent', b)) el.style.top = `${Math.round((a.y + b.y) / 2)}px`;
  }, [ref, shown, tracker]);
}

/**
 * Whose turn it is, said once as a sweep across the table (PARITY 32) — and at the start of the
 * game who goes first (PARITY 65). Timed by the director's `turn.start` / `game.start` cues; it
 * never takes input, so the player can act while it fades.
 */
export function TurnBanner() {
  const controller = useMatch();
  const opponent = useMatchState((s) => plainName(s.presented.players.opponent.username, s.presented.isAIGame));
  const [shown, setShown] = useState<Shown | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useCentreLine(ref, shown);

  useEffect(() => {
    const offStart = controller.cues.on('game.start', ({ firstSide, duration }, meta) => {
      setShown({ key: Date.now(), kind: 'first', side: firstSide, seconds: Math.max(1.2, Math.min(duration, 2.4)) / meta.rate });
    });
    const offTurn = controller.cues.on('turn.start', ({ side, bannerFor }, meta) => {
      setShown({ key: Date.now(), kind: 'turn', side, seconds: Math.max(0.6, bannerFor) / meta.rate });
    });
    return () => {
      offStart();
      offTurn();
    };
  }, [controller]);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown((s) => (s === shown ? null : s)), shown.seconds * 1000);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;
  const text = shown.kind === 'first' ? TURN_TEXT.first(shown.side, opponent) : shown.side === 'self' ? TURN_TEXT.self : TURN_TEXT.opponent(opponent);
  return (
    <div ref={ref} className={styles.banner} data-side={shown.side} data-kind={shown.kind} style={{ ['--banner-ms' as string]: `${Math.round(shown.seconds * 1000)}ms` }} key={shown.key} role="status" aria-live="polite" data-testid="turn-banner">
      <span className={styles.band} aria-hidden="true" />
      <span className={styles.text}>{text}</span>
    </div>
  );
}
