import { memo, useRef } from 'react';
import { DECK_SIZE } from '../../data/rules';
import type { Deck } from '../../data/types';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { IconButton } from '../../ui/components/IconButton';
import { Spinner } from '../../ui/components/Spinner';
import { cx } from '../../ui/cx';
import { cardArtUrl } from './shared/art';
import { deckDisplayName, deckStatusShort, TYPE_PLURAL, type DeckSummary } from './shared/cardModel';
import { useShake, type Nudge } from './shared/feedback';
import { Glyph } from './shared/glyphs';
import { ManaCurve } from './shared/ManaCurve';
import styles from './DeckTile.module.css';

export interface DeckTileProps {
  deck: Deck;
  summary: DeckSummary;
  /** A mutation on this deck is running. */
  busy?: boolean;
  /** Another mutation is running: no new ones from this tile. */
  locked?: boolean;
  /** Shake + reason sentence ("can't activate"). */
  nudge?: Nudge | null;
  onActivate: (deck: Deck) => void;
  onEdit: (deck: Deck) => void;
  onRename: (deck: Deck) => void;
  onDelete: (deck: Deck) => void;
}

/**
 * One deck in the list: cover art of its signature card, name, card count and validity, mana
 * curve, type mix, active marker. The tile body sets the deck active (PARITY 94); edit, rename
 * and delete are separate buttons (no nested controls).
 */
export const DeckTile = memo(function DeckTile({ deck, summary, busy = false, locked = false, nudge, onActivate, onEdit, onRename, onDelete }: DeckTileProps) {
  const ref = useRef<HTMLElement>(null);
  useShake(ref, nudge?.seq);
  const name = deckDisplayName(deck);
  const status = deckStatusShort(summary);
  // Full rule for screen readers, without a doubled period (review L10).
  const statusLong = (summary.playable ? status : (summary.issues[0]?.message ?? status)).replace(/\.$/, '');
  const nameHint = summary.nameProblem ? (deck.name.trim() ? 'Name too long: rename it' : 'No name: rename it') : null;
  const cover = summary.cover;
  const typeLine = (['unit', 'spell', 'secret'] as const)
    .filter((t) => summary.types[t] > 0)
    .map((t) => `${summary.types[t]} ${TYPE_PLURAL[t]}`)
    .join(' · ');
  const statusId = `deck-${deck.id}-status`;

  return (
    <article ref={ref} className={cx(styles.tile, deck.isActive && styles.active, !summary.playable && styles.invalid)} aria-label={name} data-deck-id={deck.id}>
      <button type="button" className={styles.select} aria-pressed={deck.isActive} aria-describedby={statusId} disabled={locked || busy} onClick={() => onActivate(deck)}>
        <span className={styles.cover} aria-hidden="true">
          {cover ? (
            <img src={cardArtUrl(cover.image, 'tile')} alt="" loading="lazy" decoding="async" draggable={false} />
          ) : (
            <span className={styles.coverEmpty}>
              <Glyph name="deck" />
            </span>
          )}
        </span>
        <span className={styles.plaque}>
          <span className={cx(styles.name, !deck.name.trim() && styles.nameMissing)} title={name}>
            {name}
          </span>
        </span>
        {deck.isActive ? (
          <span className={styles.activeTag}>
            <Icon name="crown" /> Active
          </span>
        ) : (
          <span className={styles.hint} aria-hidden="true">
            {summary.playable ? 'Make active' : 'Unfinished'}
          </span>
        )}
        <span className="v2-visually-hidden">{deck.isActive ? ' (active deck)' : ' — make this your active deck'}</span>
      </button>

      <div className={styles.info} id={statusId}>
        <span className={cx(styles.count, summary.playable ? styles.ok : styles.bad)}>
          <Icon name={summary.playable ? 'check' : 'alert'} />
          <span className={styles.countNum}>
            {summary.size}/{DECK_SIZE}
          </span>
          <span className="v2-visually-hidden">
            {' '}
            cards. {statusLong}.{nameHint ? ` ${nameHint}.` : ''}
          </span>
        </span>
        <ManaCurve curve={summary.curve} variant="spark" className={styles.spark} />
      </div>
      <p className={cx(styles.meta, (!summary.playable || nameHint) && styles.metaBad)}>
        {!summary.playable ? status : (nameHint ?? (typeLine || 'No cards'))}
      </p>

      <div className={styles.actions}>
        <div className={styles.editSlot}>
          <Button variant="cta" tone={summary.playable ? 'violet' : 'teal'} size="sm" fullWidth onClick={() => onEdit(deck)} disabled={busy}>
            {summary.playable ? 'Edit' : 'Finish'}
          </Button>
        </div>
        <IconButton icon={<Glyph name="pencil" className={styles.glyph} />} label={`Rename ${name}`} size="sm" tone="violet" onClick={() => onRename(deck)} disabled={locked || busy} />
        <IconButton icon={<Glyph name="trash" className={styles.glyph} />} label={`Delete ${name}`} size="sm" tone="violet" onClick={() => onDelete(deck)} disabled={locked || busy} />
      </div>

      {busy && (
        <span className={styles.busy}>
          <Spinner size="md" label="Working" />
        </span>
      )}
      {nudge && (
        <span className={styles.bubble} role="status">
          {nudge.reason}
        </span>
      )}
    </article>
  );
});
