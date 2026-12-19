import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { CardTile } from '../../ui';
import { useAnchored, useHud } from '../hudContext';
import type { ScreenPoint } from '../projection/projector';
import { designUnit } from '../projection/tracker';
import { plateDetail } from '../plates/layout';
import { inspectPlace, inspectView, type InspectView } from './inspectView';
import styles from './InspectPanel.module.css';

/** Keeps the panel (up to ~half a large card tall) on screen, in design px. */
const CLAMP = 260;

function Body({ view, artUrl }: { view: InspectView; artUrl?: (image: string) => string | undefined }) {
  const chips =
    view.chips.length > 0 ? (
      <ul className={styles.chips}>
        {view.chips.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    ) : null;
  if (view.kind === 'card') {
    return (
      <>
        <CardTile card={view.card} size="inspect" className={styles.card} artUrl={artUrl?.(view.card.image)} />
        {chips}
      </>
    );
  }
  return (
    <div className={styles.info}>
      <p className={styles.title}>{view.title}</p>
      <p className={styles.subtitle}>{view.subtitle}</p>
      {view.lines.map((line) => (
        <p key={line} className={styles.line}>
          {line}
        </p>
      ))}
      {chips}
    </div>
  );
}

/**
 * The large card / info for whatever the player inspects (board hover, long-press, right-click, a
 * card name in the log): beside the piece, towards the middle of the screen; a hand card's rules
 * to the right of the lifted card.
 * Takes no input; Esc or a press anywhere off the board closes it (the board closes its own).
 */
export function InspectPanel() {
  const controller = useMatch();
  const { tracker, info } = useHud();
  const target = useMatchState((s) => s.inspect);
  const snapshot = useMatchState((s) => s.presented);
  const over = snapshot.result !== null;
  const view = useMemo(() => (target ? inspectView(target, snapshot, (side) => plateDetail(side, info)) : null), [target, snapshot, info]);
  const place = target ? inspectPlace(target) : null;
  const placeKey = place?.key ?? null;
  const hand = place?.hand ?? false;
  const shown = view !== null && !over;
  const anchor = useAnchored<HTMLDivElement>(shown && placeKey ? { key: placeKey, clamp: CLAMP } : null);
  const node = useRef<HTMLDivElement | null>(null);
  const point = useRef<ScreenPoint>({ x: 0, y: 0 });

  // Which way it opens, decided once per target (no per-frame work).
  useLayoutEffect(() => {
    const el = node.current;
    if (!el || !placeKey) return;
    if (!hand) {
      el.dataset.side = tracker.locate(placeKey, point.current) && point.current.x > window.innerWidth / 2 ? 'left' : 'right';
      return;
    }
    // A hand card's rules: flush right of the lifted card; left of it when the screen ends first.
    el.dataset.side = 'right';
    el.style.removeProperty('--hand-gap');
    const box = el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth : 0;
    const centre = { x: 0, y: 0 };
    if (!tracker.locate(placeKey, point.current) || !tracker.locate(placeKey.replace(/:right$/, ''), centre)) return;
    const u = designUnit(window.innerWidth, window.innerHeight);
    const gap = Math.max(8, 14 * u);
    if (point.current.x + gap + box <= window.innerWidth - gap) return;
    el.dataset.side = 'left';
    el.style.setProperty('--hand-gap', `${Math.round(2 * (point.current.x - centre.x) + gap)}px`);
  }, [tracker, placeKey, hand, shown]);

  // Esc, or a press outside the board (the board handles presses on itself).
  useEffect(() => {
    if (!target) return;
    const close = () => controller.setInspect(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [controller, target]);

  if (!view || !shown) return null;
  return (
    <div
      ref={(el) => {
        node.current = el;
        anchor(el);
      }}
      className={styles.anchor}
      data-testid="inspect-panel"
      data-hand={hand || undefined}
    >
      <div className={styles.panel} role="status" aria-live="polite">
        <Body view={view} artUrl={info.artUrl} />
      </div>
    </div>
  );
}
