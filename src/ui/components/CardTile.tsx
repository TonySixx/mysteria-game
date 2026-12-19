import { forwardRef, memo, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import type { Rarity } from '../tokens';
import { cardTileLabel, type CardTileProps, type CardTileSize } from './cardTileModel';
import { Icon } from './Icon';
import styles from './CardTile.module.css';

const FRAME: Record<Rarity | 'none', string> = {
  none: styles.silver,
  common: styles.silver,
  uncommon: styles.silver,
  rare: styles.sapphire,
  epic: styles.amethyst,
  legendary: styles.gold,
};

/** Long names shrink so they stay on the ribbon (one line). */
function nameScale(name: string, size: CardTileSize): number {
  const room = size === 'row' ? 22 : 12.5;
  return Math.max(0.62, Math.min(1, room / Math.max(1, name.length)));
}

/** Long rules texts shrink so the whole text fits the plate of the big card (it never scrolls). */
function effectScale(effect: string | null | undefined): number {
  const length = effect?.length ?? 0;
  if (length <= 96) return 1;
  return Math.max(0.78, 96 / length);
}

function reducedMotion(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduce';
}

function tilt(e: ReactPointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse' || reducedMotion()) return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--tilt-x', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
  el.style.setProperty('--tilt-y', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
}

function untilt(e: ReactPointerEvent<HTMLElement>) {
  e.currentTarget.style.removeProperty('--tilt-x');
  e.currentTarget.style.removeProperty('--tilt-y');
}

const CardTileImpl = forwardRef<HTMLElement, CardTileProps>(function CardTile(
  {
    card,
    size,
    owned,
    inDeck,
    notOwned = false,
    atLimit = false,
    isNew = false,
    disabled = false,
    selected = false,
    invalid = false,
    artUrl,
    videoUrl,
    playVideo = false,
    hoverFx = false,
    overlay,
    trailing,
    as = 'div',
    className,
    style,
    onClick,
    onPointerEnter,
    onPointerMove,
    onPointerLeave,
    'aria-label': ariaLabel,
    ...rest
  },
  ref,
) {
  const isButton = as === 'button';
  const unit = card.type === 'unit';
  const label = ariaLabel ?? cardTileLabel(card, { owned, inDeck, notOwned, atLimit, isNew });
  const rarity = card.rarity ?? 'none';
  const showVideo = Boolean(playVideo && videoUrl);
  const vars = { '--name-scale': nameScale(card.name, size), '--effect-scale': size === 'inspect' ? effectScale(card.effect) : 1, ...style } as CSSProperties;

  const root = cx(
    styles.tile,
    styles[size],
    FRAME[rarity],
    styles[`r-${rarity}`],
    styles[card.type],
    notOwned && styles.notOwned,
    atLimit && styles.atLimit,
    disabled && styles.disabled,
    selected && styles.selected,
    invalid && styles.invalid,
    hoverFx && styles.hoverFx,
    isButton && styles.button,
    className,
  );

  const handlers = {
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      if (disabled) return;
      if (isButton) playUiSound(UI_SOUNDS.click);
      onClick?.(e);
    },
    onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
      if (isButton && e.pointerType === 'mouse' && !disabled) playUiSound(UI_SOUNDS.hover);
      onPointerEnter?.(e);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (hoverFx) tilt(e);
      onPointerMove?.(e);
    },
    onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => {
      if (hoverFx) untilt(e);
      onPointerLeave?.(e);
    },
  };

  const art = artUrl ? <img className={styles.img} src={artUrl} alt="" loading="lazy" decoding="async" draggable={false} /> : <span className={styles.placeholder} />;
  const video = showVideo ? <video className={styles.video} src={videoUrl} poster={artUrl} muted playsInline loop autoPlay preload="none" aria-hidden="true" /> : null;

  const body =
    size === 'row' ? (
      <>
        <span className={styles.rowArt} aria-hidden="true">
          {art}
          {video}
        </span>
        <span className={styles.rowMana} aria-hidden="true">
          <span>{card.manaCost}</span>
        </span>
        <span className={styles.rowName} aria-hidden="true">
          {card.name}
        </span>
        {inDeck ? (
          <span className={styles.rowCount} aria-hidden="true">
            {card.rarity === 'legendary' && inDeck === 1 ? '★' : `×${inDeck}`}
          </span>
        ) : null}
        {atLimit && (
          <span className={styles.rowLock} aria-hidden="true">
            <Icon name="lock" />
          </span>
        )}
        {trailing !== undefined && <span className={styles.trailing}>{trailing}</span>}
      </>
    ) : (
      <>
        <span className={styles.face} aria-hidden="true">
          <span className={styles.body} />
          <span className={styles.art}>
            {art}
            {video}
            {isNew && <span className={styles.sash}>New</span>}
            {notOwned && <span className={styles.notOwnedBand}>Not owned</span>}
          </span>
          <span className={styles.plate}>
            <span className={styles.effect}>
              <span className={styles.effectText}>{card.effect}</span>
            </span>
          </span>
          <span className={cx(styles.socket, styles.mana)} />
          <span className={cx(styles.socket, styles.crest)} />
          <span className={cx(styles.socket, styles.gem)} />
          <span className={cx(styles.socket, styles.atk)} />
          <span className={cx(styles.socket, styles.hp)} />
          <span className={styles.frame} />
          <span className={cx(styles.num, styles.manaNum, card.manaCost > 9 && styles.wide)}>{card.manaCost}</span>
          {unit && card.attack !== null && <span className={cx(styles.num, styles.atkNum, card.attack > 9 && styles.wide)}>{card.attack}</span>}
          {unit && card.health !== null && <span className={cx(styles.num, styles.hpNum, card.health > 9 && styles.wide)}>{card.health}</span>}
          <span className={styles.name}>{card.name}</span>
          {owned !== undefined && owned > 0 && <span className={styles.owned}>×{owned}</span>}
          {inDeck ? <span className={styles.inDeck}>{inDeck} in deck</span> : null}
          {atLimit && (
            <span className={styles.lock}>
              <Icon name="lock" />
            </span>
          )}
        </span>
      </>
    );

  const extra = overlay !== undefined && overlay !== null ? <span className={styles.overlay}>{overlay}</span> : null;
  if (isButton) {
    return (
      <button
        {...rest}
        {...handlers}
        ref={ref as Ref<HTMLButtonElement>}
        type="button"
        className={root}
        style={vars}
        aria-label={label}
        disabled={disabled || undefined}
        aria-pressed={rest['aria-pressed'] ?? (selected ? true : undefined)}
      >
        {body}
        {extra}
      </button>
    );
  }
  return (
    <div {...rest} {...handlers} ref={ref as Ref<HTMLDivElement>} className={root} style={vars} aria-label={label} role={rest.role ?? (overlay || trailing ? 'group' : 'img')} aria-disabled={disabled || undefined}>
      {body}
      {extra}
    </div>
  );
});

/** 2D card (collection, deck builder, store summaries, inspect). Pure CSS + one lazy `<img>`. */
export const CardTile = memo(CardTileImpl);

/** Loading stand-in with the same box as a tile of that size. */
export function CardTileSkeleton({ size }: { size: CardTileSize }) {
  return (
    <span className={cx(styles.tile, styles[size], styles.skeleton)} aria-hidden="true">
      {size !== 'row' && (
        <span className={styles.face}>
          <span className={styles.body} />
        </span>
      )}
    </span>
  );
}
