import { forwardRef, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { DECK_NAME_MAX, DECK_SIZE, type DeckIssue } from '../../../data/rules';
import type { CardDef } from '../../../data/types';
import { Icon } from '../../../ui/components/Icon';
import { Panel } from '../../../ui/components/Panel';
import { cx } from '../../../ui/cx';
import { cardArtUrl } from '../shared/art';
import { CardTile } from '../shared/card';
import { beginCardDrag, justDragged, useDropZone } from '../shared/cardMotion';
import { TYPE_PLURAL, type DeckEntry } from '../shared/cardModel';
import type { Nudge } from '../shared/feedback';
import { ManaCurve } from '../shared/ManaCurve';
import styles from './DeckPanel.module.css';

export interface DeckPanelProps {
  name: string;
  onRename: (name: string) => void;
  nameError: string | null;
  entries: readonly DeckEntry[];
  size: number;
  curve: number[];
  types: Record<'unit' | 'spell' | 'secret', number>;
  average: number;
  /** Rules the deck breaks now (local + the server's last answer), minus the size rule. */
  issues: readonly DeckIssue[];
  /** The server refused the last save. */
  refused: boolean;
  invalidIds: ReadonlySet<number>;
  /** Card ids whose + button is blocked, with the reason. */
  addBlock: (card: CardDef) => string | null;
  nudge: Nudge | null;
  onAdd: (card: CardDef, el: HTMLElement | null) => void;
  onRemove: (card: CardDef) => void;
  onInspect: (card: CardDef) => void;
  /** A card dropped from the collection. */
  onDropCard: (cardId: number) => void;
  footer: ReactNode;
  /** Phone drawer: the curve shrinks to a one-line spark next to the type mix. */
  compact?: boolean;
  className?: string;
}

/** The deck being built: name, n/30, mana curve, type mix, the sorted card list, problems. */
export const DeckPanel = forwardRef<HTMLElement, DeckPanelProps>(function DeckPanel(
  { name, onRename, nameError, entries, size, curve, types, average, issues, refused, invalidIds, addBlock, nudge, onAdd, onRemove, onInspect, onDropCard, footer, compact = false, className },
  ref,
) {
  const dropRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  useDropZone(dropRef, 'collection', onDropCard);
  const [focusRow, setFocusRow] = useState(0);
  const full = size === DECK_SIZE;
  const over = size > DECK_SIZE;
  const missing = DECK_SIZE - size;
  const nameLength = [...name.trim()].length;

  const onRowsKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('li[data-row]');
    if (!li || (e.target as HTMLElement).closest('[data-plus]')) return;
    const index = Number(li.dataset.row);
    const entry = entries[index];
    if (!entry) return;
    let next: number;
    if (e.key === 'ArrowDown') next = Math.min(entries.length - 1, index + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = entries.length - 1;
    else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      onAdd(entry.card, li.querySelector('[data-row-tile]'));
      return;
    } else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '-') {
      e.preventDefault();
      refocus.current = index;
      onRemove(entry.card);
      return;
    } else if (e.key === 'i' || e.key === 'I') {
      e.preventDefault();
      onInspect(entry.card);
      return;
    } else return;
    e.preventDefault();
    setFocusRow(next);
    li.parentElement?.querySelector<HTMLElement>(`li[data-row="${next}"] [data-row-tile]`)?.focus();
  };

  const rowFocus = Math.min(focusRow, Math.max(0, entries.length - 1));

  // Removing the last copy unmounts the focused row: focus moves to the row now in its place (or
  // the one above), or to the empty deck area, never to <body> (review M4).
  const refocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = refocus.current;
    refocus.current = null;
    const zone = dropRef.current;
    if (index === null || !zone) return;
    const active = document.activeElement;
    if (active && active !== document.body && zone.contains(active)) return;
    const next = Math.min(index, entries.length - 1);
    const target = next >= 0 ? zone.querySelector<HTMLElement>(`li[data-row="${next}"] [data-row-tile]`) : zone;
    target?.focus({ preventScroll: false });
  }, [entries]);

  return (
    <Panel ref={ref} as="section" variant={compact ? 'inset' : 'ornate'} padding={compact ? 'none' : 'sm'} className={cx(styles.panel, className)} aria-label="Your deck">
      <div className={styles.head}>
        <div className={styles.nameField}>
          <label htmlFor={nameId} className={styles.nameLabel}>
            Deck name
          </label>
          <span className={styles.nameBox}>
            <input
              id={nameId}
              className={cx(styles.name, nameError && styles.nameBad)}
              value={name}
              maxLength={DECK_NAME_MAX + 10}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={nameError ? true : undefined}
              aria-describedby="deck-name-help"
              onChange={(e) => onRename(e.currentTarget.value)}
            />
            <span className={cx(styles.nameCount, nameLength > DECK_NAME_MAX && styles.nameCountBad)} aria-hidden="true">
              {nameLength}/{DECK_NAME_MAX}
            </span>
          </span>
          {nameError ? (
            <span id="deck-name-help" className={styles.nameError} role="alert">
              {nameError}
            </span>
          ) : (
            <span id="deck-name-help" className="v2-visually-hidden">{`${nameLength} of ${DECK_NAME_MAX} characters`}</span>
          )}
        </div>
        <div className={cx(styles.count, full && styles.countFull, over && styles.countOver)} data-deck-counter="" aria-live="polite">
          <span className={styles.countNum}>
            <b>{size}</b>/{DECK_SIZE}
          </span>
          <span className={styles.countText}>{full ? 'Ready to play' : over ? `Remove ${size - DECK_SIZE}` : `${missing} more ${missing === 1 ? 'card' : 'cards'}`}</span>
          <span className={styles.countBar} aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.min(1, size / DECK_SIZE)})` }} />
          </span>
        </div>
      </div>

      <div className={cx(styles.stats, compact && styles.statsCompact)}>
        <ManaCurve curve={curve} variant={compact ? 'spark' : 'chart'} className={compact ? styles.spark : styles.curve} />
        <div className={styles.mix}>
          {(['unit', 'spell', 'secret'] as const).map((t) => (
            <span key={t} className={cx(styles.mixItem, styles[t], types[t] === 0 && styles.mixZero)}>
              <b>{types[t]}</b> {TYPE_PLURAL[t]}
            </span>
          ))}
          <span className={styles.mixItem}>
            <b>{average ? average.toFixed(1) : '–'}</b> avg. cost
          </span>
        </div>
      </div>

      {issues.length > 0 && (
        <ul className={cx(styles.issues, refused && styles.refused)} aria-label={refused ? 'Why the server did not save the deck' : 'Deck problems'}>
          {refused && <li className={styles.issueHead}>The deck was not saved:</li>}
          {issues.map((issue, i) => {
            // Name the card, so a refusal for several cards does not repeat one sentence (review L7).
            const cardName = issue.cardId === undefined ? undefined : entries.find((e) => e.card.id === issue.cardId)?.card.name;
            return (
              <li key={`${issue.code}-${issue.cardId ?? i}`} className={styles.issue}>
                <Icon name="alert" />{' '}
                {cardName ? (
                  <>
                    <b>{cardName}:</b> {issue.message}
                  </>
                ) : (
                  issue.message
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div ref={dropRef} className={styles.drop} data-drop-zone="deck" tabIndex={-1}>
        {entries.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyIcon} aria-hidden="true" />
            <p>
              <b>Your deck is empty.</b> Click cards in your collection to add them
              <span className={styles.mouseOnly}> — or drag them here</span>.
            </p>
          </div>
        ) : (
          <ul className={styles.rows} aria-label={`Cards in the deck, ${size} of ${DECK_SIZE}`} onKeyDown={onRowsKey}>
            {entries.map((entry, index) => {
              const { card, quantity } = entry;
              const block = addBlock(card);
              const rowNudge = nudge?.key === `row-${card.id}` ? nudge : null;
              return (
                <li key={card.id} className={styles.row} data-row={index} data-row-id={card.id}>
                  <CardTile
                    as="button"
                    size="row"
                    card={card}
                    inDeck={quantity}
                    invalid={invalidIds.has(card.id)}
                    artUrl={cardArtUrl(card.image, 'thumb')}
                    className={styles.rowTile}
                    tabIndex={index === rowFocus ? 0 : -1}
                    data-row-tile=""
                    aria-label={`${card.name}, ${card.manaCost} mana, ${quantity} in deck${invalidIds.has(card.id) ? ', not allowed' : ''}. Press Enter to remove one copy.`}
                    title="Click to remove one copy"
                    onClick={() => {
                      if (justDragged()) return;
                      setFocusRow(index);
                      refocus.current = index;
                      onRemove(card);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onInspect(card);
                    }}
                    onPointerDown={(e) => beginCardDrag(e, e.currentTarget, { kind: 'deck', cardId: card.id, artUrl: cardArtUrl(card.image, 'thumb') })}
                    trailing={<span className={styles.minus} aria-hidden="true" />}
                  />
                  <button
                    type="button"
                    className={cx(styles.plus, block && styles.plusBlocked)}
                    data-plus=""
                    tabIndex={-1}
                    aria-label={block ? `Cannot add another ${card.name}: ${block}` : `Add another ${card.name}`}
                    title={block ?? 'Add one more copy'}
                    onClick={(e) => onAdd(card, e.currentTarget.parentElement?.querySelector('[data-row-tile]') ?? null)}
                  >
                    <Icon name="plus" size="0.7em" />
                  </button>
                  {rowNudge && (
                    <span className={styles.rowBubble} role="status">
                      {rowNudge.reason}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className={styles.dropHint} aria-hidden="true">
          Drop to add
        </div>
      </div>

      <div className={styles.footer}>{footer}</div>
    </Panel>
  );
});
