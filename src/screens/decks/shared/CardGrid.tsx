/**
 * Windowed card grid for the collection (154+ cards): only the visible rows (± one) are in the
 * DOM, columns follow the width, tiles keep their 5:7 portrait. One roving tab stop (arrow keys,
 * Home / End, Page Up / Down), event delegation (tiles carry no per-tile closures, so typing in
 * the search re-renders only the tiles whose props changed), legendary video on hover / focus —
 * one at a time, after a short delay, never under reduced motion, gone when scrolled away.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { CardDef } from '../../../data/types';
import { cx } from '../../../ui/cx';
import { cardArtUrl, cardVideoUrl } from './art';
import { CardTile } from './card';
import { beginCardDrag, justDragged, type DragKind } from './cardMotion';
import { reducedMotion, sfx } from './feedback';
import { TYPE_LABELS } from './cardModel';
import styles from './CardGrid.module.css';

export interface GridTileState {
  owned?: number;
  inDeck?: number;
  notOwned?: boolean;
  atLimit?: boolean;
  invalid?: boolean;
  selected?: boolean;
  /** Bubble shown over the tile (e.g. why it cannot be added). */
  overlay?: ReactNode;
  /** Extra words for screen readers ("2 in deck, at the limit"). */
  status?: string;
}

export interface CardGridProps {
  cards: readonly CardDef[];
  /** Per-card state; called for visible tiles only. */
  tileState: (card: CardDef) => GridTileState;
  /** Click, tap, Enter or Space. */
  onActivate: (card: CardDef, el: HTMLElement) => void;
  /** Delete / Backspace / minus key (deck builder: remove one copy). */
  onSecondary?: (card: CardDef, el: HTMLElement) => void;
  /** Right click, long press, the eye button or the `i` key. */
  onInspect: (card: CardDef) => void;
  /** Mouse drag source kind (deck builder). */
  dragKind?: DragKind;
  /** Accessible name of the grid, and the verb for the action ("add to deck"). */
  label: string;
  actionHint?: string;
  empty?: ReactNode;
  className?: string;
}

/** Rows rendered above and below the viewport (fast flings, filter changes while scrolled). */
const OVERSCAN_ROWS = 2;
const VIDEO_DELAY_MS = 320;
const LONG_PRESS_MS = 480;

interface Geometry {
  cols: number;
  tileW: number;
  rowH: number;
  gap: number;
}

function cardLabel(card: CardDef, s: GridTileState): string {
  const parts = [card.name, `${card.manaCost} mana ${TYPE_LABELS[card.type]}`];
  if (card.type === 'unit') parts.push(`${card.attack ?? 0} attack, ${card.health ?? 0} health`);
  if (s.notOwned) parts.push('not owned');
  else if (s.owned) parts.push(`${s.owned} owned`);
  if (s.inDeck) parts.push(`${s.inDeck} in deck`);
  if (s.status) parts.push(s.status);
  return parts.join(', ');
}

interface CellProps extends Omit<GridTileState, 'status'> {
  card: CardDef;
  index: number;
  label: string;
  focusable: boolean;
  playVideo: boolean;
  width: number;
  description: string;
}

/** The kit frame art reaches past the 5:7 box: 10.5 % / 6.9 % of the height = 0.147 / 0.097 of the width. */
const FRAME_TOP = 0.15;
const FRAME_BOTTOM = 0.1;

const Cell = memo(function Cell({ card, index, label, owned, inDeck, notOwned, atLimit, invalid, selected, overlay, focusable, playVideo, width, description }: CellProps) {
  const videoUrl = cardVideoUrl(card.image);
  return (
    <li className={styles.cell} style={{ width, paddingTop: Math.round(width * FRAME_TOP) }} data-index={index} data-card-id={card.id}>
      <CardTile
        as="button"
        size="grid"
        card={card}
        hoverFx
        className={styles.tile}
        artUrl={cardArtUrl(card.image, 'tile')}
        videoUrl={videoUrl}
        playVideo={playVideo && Boolean(videoUrl)}
        owned={owned}
        inDeck={inDeck}
        notOwned={notOwned}
        atLimit={atLimit}
        invalid={invalid}
        selected={selected}
        tabIndex={focusable ? 0 : -1}
        aria-label={label}
        aria-describedby={description}
        data-tile=""
      />
      <button type="button" className={styles.inspect} tabIndex={-1} aria-label={`Inspect ${card.name}`} data-inspect="">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3.2" />
        </svg>
      </button>
      {overlay}
    </li>
  );
});

export function CardGrid({ cards, tileState, onActivate, onSecondary, onInspect, dragKind, label, actionHint, empty, className }: CardGridProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const [viewH, setViewH] = useState(0);
  const [startRow, setStartRow] = useState(0);
  const [focusIndex, setFocusIndex] = useState(0);
  const wantFocus = useRef(false);
  const [videoId, setVideoId] = useState<number | null>(null);
  const videoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPress = useRef<{ timer: ReturnType<typeof setTimeout>; fired: boolean } | null>(null);
  const hintId = useId();

  // Columns from the width and the tile size the CSS wants (probe element), rows from height.
  useLayoutEffect(() => {
    const el = scroller.current;
    const p = probe.current;
    if (!el || !p) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const width = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (width <= 0) return; // hidden or not laid out (jsdom): keep the last geometry
      const min = p.offsetWidth || 150;
      // The kit frame overflows the tile box by 4.3 % per side, so the gap must cover 8.6 %.
      const gap = Math.max(14, Math.round(min * 0.16));
      const cols = Math.max(1, Math.floor((width + gap) / (min + gap)));
      const tileW = Math.floor((width - gap * (cols - 1)) / cols);
      // tile 1.4 × width + the frame's overflow (crest 10.5 % of the height above, point 6.9 %
      // below; FRAME_TOP / FRAME_BOTTOM in widths). Only legendaries have the crest, so the other
      // rows read as spaced by it.
      const rowH = Math.round(tileW * (1.4 + FRAME_TOP + FRAME_BOTTOM));
      setGeo((g) => (g && g.cols === cols && g.tileW === tileW && g.rowH === rowH ? g : { cols, tileW, rowH, gap }));
      setViewH(el.clientHeight);
      // A resize keeps scrollTop but changes the row height and columns: the window must follow
      // the scroll position, not the old row index, or it renders rows far off-screen (review H2).
      const row = Math.floor(el.scrollTop / rowH);
      setStartRow((r) => (r === row ? r : row));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cols = geo?.cols ?? 1;
  const rowH = geo?.rowH ?? 300;
  const rows = Math.ceil(cards.length / cols);
  const visibleRows = Math.max(1, Math.ceil(viewH / rowH));
  const first = Math.max(0, Math.min(startRow, rows - 1) - OVERSCAN_ROWS);
  const last = Math.min(rows - 1, startRow + visibleRows + OVERSCAN_ROWS);
  const from = first * cols;
  const to = Math.min(cards.length, (last + 1) * cols);

  const stopVideo = useCallback(() => {
    if (videoTimer.current) clearTimeout(videoTimer.current);
    videoTimer.current = null;
    setVideoId(null);
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const row = Math.floor(el.scrollTop / rowH);
    setStartRow((r) => (r === row ? r : row));
    stopVideo();
  }, [rowH, stopVideo]);

  // Keep the focused index valid when the list shrinks (typing in the search).
  const focus = Math.min(focusIndex, Math.max(0, cards.length - 1));

  const scrollIntoRow = useCallback(
    (index: number) => {
      const el = scroller.current;
      if (!el) return;
      const row = Math.floor(index / cols);
      const top = row * rowH;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + rowH > el.scrollTop + el.clientHeight) el.scrollTop = top + rowH - el.clientHeight;
      setStartRow(Math.floor(el.scrollTop / rowH));
    },
    [cols, rowH],
  );

  useEffect(() => {
    if (!wantFocus.current) return;
    wantFocus.current = false;
    scroller.current?.querySelector<HTMLElement>(`li[data-index="${focus}"] [data-tile]`)?.focus({ preventScroll: true });
  });

  useEffect(() => () => {
    if (videoTimer.current) clearTimeout(videoTimer.current);
    if (longPress.current) clearTimeout(longPress.current.timer);
  }, []);

  const cardAt = (target: EventTarget | null): { card: CardDef; index: number; cell: HTMLElement; tile: HTMLElement } | null => {
    const cell = (target as HTMLElement | null)?.closest?.<HTMLElement>('li[data-index]');
    if (!cell) return null;
    const index = Number(cell.dataset.index);
    const card = cards[index];
    const tile = cell.querySelector<HTMLElement>('[data-tile]');
    return card && tile ? { card, index, cell, tile } : null;
  };

  // The inspect dialog plays its own video: never two at once (review L3).
  const inspect = (card: CardDef) => {
    stopVideo();
    onInspect(card);
  };

  const hoverVideo = (card: CardDef | null) => {
    if (videoTimer.current) clearTimeout(videoTimer.current);
    videoTimer.current = null;
    if (!card || !cardVideoUrl(card.image) || reducedMotion()) {
      if (videoId !== null) setVideoId(null);
      return;
    }
    if (videoId === card.id) return;
    videoTimer.current = setTimeout(() => setVideoId(card.id), VIDEO_DELAY_MS);
  };

  const onClick = (e: MouseEvent<HTMLUListElement>) => {
    const hit = cardAt(e.target);
    if (!hit) return;
    if (longPress.current?.fired || justDragged()) {
      longPress.current = null;
      return;
    }
    setFocusIndex(hit.index);
    if ((e.target as HTMLElement).closest('[data-inspect]')) {
      sfx('card.hover');
      inspect(hit.card);
      return;
    }
    onActivate(hit.card, hit.tile);
  };

  const onContextMenu = (e: MouseEvent<HTMLUListElement>) => {
    const hit = cardAt(e.target);
    if (!hit) return;
    e.preventDefault();
    inspect(hit.card);
  };

  const onPointerDown = (e: PointerEvent<HTMLUListElement>) => {
    const hit = cardAt(e.target);
    if (!hit || (e.target as HTMLElement).closest('[data-inspect]')) return;
    if (e.pointerType === 'touch') {
      if (longPress.current) clearTimeout(longPress.current.timer);
      const state = { fired: false, timer: setTimeout(() => {
        state.fired = true;
        inspect(hit.card);
      }, LONG_PRESS_MS) };
      longPress.current = state;
      return;
    }
    longPress.current = null;
    if (dragKind) beginCardDrag(e, hit.tile, { kind: dragKind, cardId: hit.card.id, artUrl: cardArtUrl(hit.card.image, 'thumb') });
  };
  const cancelLongPress = () => {
    if (longPress.current && !longPress.current.fired) {
      clearTimeout(longPress.current.timer);
      longPress.current = null;
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const hit = cardAt(e.target);
    if (!hit || (e.target as HTMLElement).closest('[data-inspect]')) return;
    let next: number;
    switch (e.key) {
      case 'ArrowRight':
        next = Math.min(cards.length - 1, hit.index + 1);
        break;
      case 'ArrowLeft':
        next = Math.max(0, hit.index - 1);
        break;
      case 'ArrowDown':
        next = Math.min(cards.length - 1, hit.index + cols);
        break;
      case 'ArrowUp':
        next = Math.max(0, hit.index - cols);
        break;
      case 'Home':
        next = e.ctrlKey ? 0 : hit.index - (hit.index % cols);
        break;
      case 'End':
        next = e.ctrlKey ? cards.length - 1 : Math.min(cards.length - 1, hit.index - (hit.index % cols) + cols - 1);
        break;
      case 'PageDown':
        next = Math.min(cards.length - 1, hit.index + cols * visibleRows);
        break;
      case 'PageUp':
        next = Math.max(0, hit.index - cols * visibleRows);
        break;
      case 'i':
      case 'I':
        e.preventDefault();
        inspect(hit.card);
        return;
      case 'Delete':
      case 'Backspace':
      case '-':
        if (onSecondary) {
          e.preventDefault();
          onSecondary(hit.card, hit.tile);
        }
        return;
      case '+':
        e.preventDefault();
        onActivate(hit.card, hit.tile);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (next === hit.index) return;
    wantFocus.current = true;
    setFocusIndex(next);
    scrollIntoRow(next);
    hoverVideo(cards[next] ?? null);
  };

  const items = useMemo(() => cards.slice(from, to), [cards, from, to]);

  return (
    <div className={cx(styles.root, className)}>
      <div ref={probe} className={styles.probe} aria-hidden="true" />
      <p id={hintId} className="v2-visually-hidden">
        {actionHint ?? 'Press Enter to select.'} Arrow keys move between cards. Press I to inspect.
      </p>
      <div ref={scroller} className={styles.scroller} onScroll={onScroll} data-drop-target={dragKind ? 'grid' : undefined}>
        {cards.length === 0 ? (
          <div className={styles.empty}>{empty}</div>
        ) : (
          <div className={styles.space} style={{ height: rows * rowH }}>
            <ul
              className={styles.list}
              aria-label={label}
              style={{ transform: `translateY(${first * rowH}px)`, gap: `0 ${geo?.gap ?? 16}px`, gridAutoRows: `${rowH}px`, gridTemplateColumns: `repeat(${cols}, ${geo?.tileW ?? 150}px)` }}
              onClick={onClick}
              onContextMenu={onContextMenu}
              onPointerDown={onPointerDown}
              onPointerUp={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onPointerMove={(e) => {
                if (e.pointerType === 'touch') cancelLongPress();
              }}
              onPointerOver={(e) => {
                if (e.pointerType === 'mouse') hoverVideo(cardAt(e.target)?.card ?? null);
              }}
              onPointerLeave={() => hoverVideo(null)}
              onFocus={(e) => {
                const hit = cardAt(e.target);
                if (!hit) return;
                if (hit.index !== focus) setFocusIndex(hit.index);
                if ((e.target as HTMLElement).matches(':focus-visible')) hoverVideo(hit.card);
              }}
              onBlur={(e) => {
                // Focus left the grid (keyboard): the focus-started video stops (review L3).
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hoverVideo(null);
              }}
              onKeyDown={onKeyDown}
            >
              {items.map((card, i) => {
                const index = from + i;
                const st = tileState(card);
                return (
                  <Cell
                    key={card.id}
                    card={card}
                    index={index}
                    label={cardLabel(card, st)}
                    owned={st.owned}
                    inDeck={st.inDeck}
                    notOwned={st.notOwned}
                    atLimit={st.atLimit}
                    invalid={st.invalid}
                    selected={st.selected}
                    overlay={st.overlay}
                    focusable={index === focus || (focus < from || focus >= to ? index === from : false)}
                    playVideo={videoId === card.id}
                    width={geo?.tileW ?? 150}
                    description={hintId}
                  />
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
