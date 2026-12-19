import type { ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import { RARITY_LABELS, type Rarity } from '../tokens';
import { CountBadge } from './CountBadge';
import { Icon } from './Icon';
import { RarityGem } from './RarityGem';
import { StatGem } from './StatGem';
import styles from './CardTile.module.css';

export interface CardTileProps {
  name: string;
  cost: number;
  rarity: Rarity;
  artUrl: string;
  /** Units show attack and health; spells do not. */
  kind?: 'unit' | 'spell';
  attack?: number;
  health?: number;
  /** Rules text (plain text). */
  text?: ReactNode;
  /** Copies owned / in deck (×N badge). */
  count?: number;
  /** false = not in the collection (dimmed, lock). */
  owned?: boolean;
  isNew?: boolean;
  selected?: boolean;
  disabled?: boolean;
  /** Makes the card a button (add to deck, inspect). */
  onClick?: () => void;
  /** Accessible label override (default: "Name, rarity, cost N, A/H"). */
  label?: string;
  /** Compact = art, cost and stats only (deck lists, small grids). */
  compact?: boolean;
  className?: string;
}

/**
 * 2D card for the deck builder, collection and store (the 3D card is the board's). Scales with
 * its width (container units): set the width via className or the parent grid.
 */
export function CardTile({ name, cost, rarity, artUrl, kind = 'unit', attack, health, text, count, owned = true, isNew, selected, disabled, onClick, label, compact = false, className }: CardTileProps) {
  const stats = kind === 'unit' && attack !== undefined && health !== undefined ? `, ${attack} attack, ${health} health` : '';
  const aria = label ?? `${name}, ${RARITY_LABELS[rarity]} ${kind}, cost ${cost}${stats}${owned ? '' : ', not owned'}${count && count > 1 ? `, ${count} copies` : ''}`;
  const body = (
    <>
      <span className={styles.frame} aria-hidden="true">
        <span className={styles.art}>
          <img src={artUrl} alt="" loading="lazy" decoding="async" draggable={false} />
        </span>
        <span className={styles.banner}>
          <span className={styles.name}>{name}</span>
        </span>
        {!compact && <span className={styles.text}>{text}</span>}
        <span className={styles.rarity}>
          <RarityGem rarity={rarity} />
        </span>
      </span>
      <StatGem className={styles.cost} kind="mana" value={cost} />
      {kind === 'unit' && attack !== undefined && <StatGem className={styles.attack} kind="attack" value={attack} />}
      {kind === 'unit' && health !== undefined && <StatGem className={styles.health} kind="health" value={health} />}
      {count !== undefined && count > 1 && <CountBadge className={styles.count} count={count} times />}
      {isNew && <span className={styles.new}>New</span>}
      {!owned && (
        <span className={styles.lock} aria-hidden="true">
          <Icon name="lock" tone="gold" />
        </span>
      )}
    </>
  );
  const cls = cx(styles.card, styles[rarity], kind === 'spell' && styles.spell, compact && styles.compact, !owned && styles.unowned, selected && styles.selected, disabled && styles.disabled, onClick && styles.interactive, className);
  if (!onClick) {
    return (
      <div className={cls} role="img" aria-label={aria}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      aria-label={aria}
      aria-pressed={selected === undefined ? undefined : selected}
      disabled={disabled}
      onPointerEnter={(e) => e.pointerType === 'mouse' && !disabled && playUiSound(UI_SOUNDS.hover)}
      onClick={() => {
        playUiSound(UI_SOUNDS.click);
        onClick();
      }}
    >
      {body}
    </button>
  );
}
