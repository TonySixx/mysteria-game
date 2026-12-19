/**
 * TEMPORARY STAND-IN for WP-UI's `CardTile` (requested 2026-12-19 with exactly these props).
 * Every deck/collection screen imports the card only through `./card` (one line to swap).
 * Look: the portrait cards of references/C (battlefield.png hand, pack-opening.png): gilded
 * frame with a rarity trim, blue mana gem top-left, art window, gold name ribbon, text plate,
 * amber attack / ruby health gems, rarity gem in the middle. Sizes scale with the tile width
 * (container query units), so one tile works from phone to 4K.
 */
import { forwardRef, memo, useCallback, type HTMLAttributes, type PointerEvent, type ReactNode } from 'react';
import { RarityGem } from '../../../ui/components/RarityGem';
import { StatGem } from '../../../ui/components/StatGem';
import { cx } from '../../../ui/cx';
import { RARITY_LABELS, type Rarity } from '../../../ui/tokens';
import { TYPE_LABELS } from './cardModel';
import styles from './CardTile.module.css';

export interface CardTileCard {
  id?: number;
  name: string;
  type: 'unit' | 'spell' | 'secret';
  rarity: Rarity | null;
  manaCost: number;
  attack: number | null;
  health: number | null;
  effect: string;
  image: string;
}

export interface CardTileProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  card: CardTileCard;
  size: 'grid' | 'row' | 'inspect';
  owned?: number;
  inDeck?: number;
  notOwned?: boolean;
  atLimit?: boolean;
  isNew?: boolean;
  disabled?: boolean;
  selected?: boolean;
  invalid?: boolean;
  artUrl?: string;
  videoUrl?: string;
  playVideo?: boolean;
  hoverFx?: boolean;
  overlay?: ReactNode;
  trailing?: ReactNode;
  as?: 'button' | 'div';
}

function tilt(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;
  const el = event.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (event.clientX - r.left) / r.width - 0.5;
  const y = (event.clientY - r.top) / r.height - 0.5;
  el.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
  el.style.setProperty('--ry', `${(x * 11).toFixed(2)}deg`);
  el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
  el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
}

function untilt(event: PointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  el.style.removeProperty('--rx');
  el.style.removeProperty('--ry');
}

const CardTileImpl = forwardRef<HTMLElement, CardTileProps>(function CardTile(
  { card, size, owned, inDeck, notOwned, atLimit, isNew, disabled, selected, invalid, artUrl, videoUrl, playVideo, hoverFx = false, overlay, trailing, as = 'div', className, onPointerMove, onPointerLeave, ...rest },
  ref,
) {
  const rarity = card.rarity ?? 'common';
  const move = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (hoverFx) tilt(e);
      onPointerMove?.(e as PointerEvent<HTMLButtonElement & HTMLDivElement>);
    },
    [hoverFx, onPointerMove],
  );
  const leave = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (hoverFx) untilt(e);
      onPointerLeave?.(e as PointerEvent<HTMLButtonElement & HTMLDivElement>);
    },
    [hoverFx, onPointerLeave],
  );
  const Tag = as;
  const common = {
    ref: ref as never,
    className: cx(styles.tile, styles[size], styles[rarity], notOwned && styles.notOwned, atLimit && styles.atLimit, disabled && styles.disabled, selected && styles.selected, invalid && styles.invalid, hoverFx && styles.fx, className),
    'data-rarity': rarity,
    onPointerMove: move,
    onPointerLeave: leave,
    ...(as === 'button' ? { type: 'button' as const, disabled } : {}),
    ...rest,
  };

  if (size === 'row') {
    return (
      <Tag {...common}>
        <span className={styles.rowArt} aria-hidden="true">
          {artUrl && <img src={artUrl} alt="" loading="lazy" decoding="async" draggable={false} />}
        </span>
        <span className={styles.rowMana}>
          <StatGem kind="mana" value={card.manaCost} size="100%" />
        </span>
        <span className={styles.rowName}>{card.name}</span>
        <span className={styles.rowCount} aria-label={card.rarity === 'legendary' ? 'Legendary, 1 copy' : `${inDeck ?? 1} ${inDeck === 1 ? 'copy' : 'copies'}`}>
          {card.rarity === 'legendary' ? '★' : `×${inDeck ?? 1}`}
        </span>
        {trailing}
        {overlay}
      </Tag>
    );
  }

  const unit = card.type === 'unit';
  return (
    <Tag {...common}>
      <span className={styles.body}>
        <span className={styles.frame} aria-hidden="true" />
        <span className={styles.art} aria-hidden="true">
          {artUrl && <img src={artUrl} alt="" loading={size === 'inspect' ? 'eager' : 'lazy'} decoding="async" draggable={false} />}
          {playVideo && videoUrl && <video className={styles.video} src={videoUrl} poster={artUrl} muted playsInline loop autoPlay preload="auto" />}
          <span className={styles.glare} />
        </span>
        <span className={styles.ribbon}>
          <span className={styles.name}>{card.name}</span>
        </span>
        <span className={styles.plate}>
          {!unit && <span className={styles.type}>{TYPE_LABELS[card.type]}</span>}
          <span className={styles.text}>{card.effect}</span>
        </span>
        <span className={styles.mana}>
          <StatGem kind="mana" value={card.manaCost} size="100%" />
        </span>
        {unit && (
          <>
            <span className={styles.attack}>
              <StatGem kind="attack" value={card.attack ?? 0} size="100%" />
            </span>
            <span className={styles.health}>
              <StatGem kind="health" value={card.health ?? 0} size="100%" />
            </span>
          </>
        )}
        <span className={styles.gem}>
          <RarityGem rarity={rarity} size="100%" />
        </span>
        {card.type === 'secret' && <span className={styles.seal} aria-hidden="true">?</span>}
        {notOwned && <span className={styles.notOwnedTag}>Not owned</span>}
        {isNew && <span className={styles.newTag}>New</span>}
      </span>
      {owned !== undefined && owned > 0 && (
        <span className={styles.owned} title="Number of copies you own of this card" aria-label={`${owned} owned`}>
          ×{owned}
        </span>
      )}
      {inDeck !== undefined && inDeck > 0 && (
        <span key={inDeck} className={styles.inDeck} aria-label={`${inDeck} in deck`}>
          {inDeck}
        </span>
      )}
      {atLimit && <span className={styles.limit} aria-hidden="true" />}
      {overlay}
      <span className="v2-visually-hidden">{`${RARITY_LABELS[rarity]} ${TYPE_LABELS[card.type]}`}</span>
    </Tag>
  );
});

/** Memoised: the grid re-renders only the tiles whose props changed. */
export const CardTile = memo(CardTileImpl);

export function CardTileSkeleton({ size, className }: { size: CardTileProps['size']; className?: string }) {
  return <span className={cx(styles.skeleton, styles[`sk-${size}`], className)} aria-hidden="true" />;
}
