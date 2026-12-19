import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import type { SceneCard, SceneCardBack, ScenePhase } from '../../scene/packOpening/types';
import { Button } from '../../ui/components/Button';
import { IconButton } from '../../ui/components/IconButton';
import { Pill } from '../../ui/components/Pill';
import { RarityChip } from '../../ui/components/RarityGem';
import { Spinner } from '../../ui/components/Spinner';
import { cx } from '../../ui/cx';
import { copyLabel, screenOrder } from './openingCards';
import type { OpeningPack } from './openingSession';
import { packArtUrl } from './packVariant';
import styles from './OpeningOverlay.module.css';

export interface Banner {
  kind: 'legendary' | 'cardBack';
  title: string;
  name: string;
}

export interface OpeningOverlayProps {
  pack: OpeningPack;
  /** Slot order. */
  cards: readonly SceneCard[];
  phase: ScenePhase;
  allRevealed: boolean;
  /** Sealed packs left in this session (the one on stage included). */
  /** Packs bought together still waiting after this one; the counter shows from 1. */
  packsWaiting: number;
  hasNext: boolean;
  banner: Banner | null;
  /** Live-region text (what was just revealed). */
  announce: string;
  drop: SceneCardBack | null;
  price: number | null;
  loadingScene: boolean;
  busy: boolean;
  onBack: () => void;
  onPrimary: () => void;
  onSkip: () => void;
  onCollection?: () => void;
  onStore: () => void;
  onCardBacks?: () => void;
}

const format = new Intl.NumberFormat('en-US');

/** DOM layer over the 3D opening (pack-opening.png): back, packs-left pill, the one big action, skip, banners, summary. */
export function OpeningOverlay(props: OpeningOverlayProps) {
  const { pack, cards, phase, packsWaiting, hasNext, banner, announce, drop, price, loadingScene, busy, onBack, onPrimary, onSkip, onCollection, onStore, onCardBacks } = props;
  const sealed = phase === 'sealed' || phase === 'tearing';
  const summary = phase === 'summary';
  const primaryLabel = sealed ? 'Open pack' : phase === 'backDrop' ? 'Continue' : summary ? (hasNext ? `Open next pack` : price !== null ? `Buy another · ${format.format(price)}` : null) : 'Reveal all';
  const order = screenOrder(cards.length);
  const newCount = cards.filter((c) => c.isNew).length;

  return (
    <div className={cx(styles.overlay, summary && styles.isSummary)}>
      <h1 className="v2-visually-hidden">{pack.packName}</h1>
      <div className={styles.topLeft}>
        <IconButton icon="arrowLeft" label="Back" size="lg" onClick={onBack} />
      </div>
      {packsWaiting > 0 && (
        <div className={styles.topRight}>
          <Pill size="lg" className={styles.counter} lead={<img className={styles.pillPack} src={packArtUrl(pack.variant, 256)} alt="" draggable={false} />} aria-label={`${packsWaiting} more ${packsWaiting === 1 ? 'pack' : 'packs'} to open`} role="img">
            <span className={styles.pillCount}>×{packsWaiting}</span>
          </Pill>
        </div>
      )}

      {sealed && (
        <p className={styles.hint} aria-hidden="true">
          Drag across the seal or tap the pack to open it
        </p>
      )}
      {(phase === 'revealing' || phase === 'opening') && !props.allRevealed && (
        <p className={styles.hint} aria-hidden="true">
          Tap a card to flip it
        </p>
      )}

      {banner && (
        <div key={`${banner.kind}-${banner.name}`} className={cx(styles.banner, styles[banner.kind])} aria-hidden="true">
          <span className={styles.bannerTitle}>{banner.title}</span>
          <span className={styles.bannerName}>{banner.name}</span>
        </div>
      )}

      {summary && (
        <section className={styles.summary} aria-labelledby="pack-summary-title">
          <h2 id="pack-summary-title" className={styles.summaryTitle}>
            {pack.packName}
            {newCount > 0 && <span className={styles.newCount}>{newCount === 1 ? '1 new card' : `${newCount} new cards`}</span>}
          </h2>
          <ul className={styles.summaryList}>
            {order.map((slot) => {
              const card = cards[slot];
              return (
                <li key={slot} className={cx(styles.summaryItem, styles[card.rarity])}>
                  <span className="v2-visually-hidden">{`${card.name}, ${card.rarity}, ${card.isNew ? 'new' : copyLabel(card)}`}</span>
                  <span aria-hidden="true" className={styles.summaryName}>
                    {card.name}
                  </span>
                  <span aria-hidden="true" className={styles.summaryMeta}>
                    <RarityChip rarity={card.rarity} />
                    <span className={cx(styles.copy, card.isNew && styles.copyNew)}>{copyLabel(card)}</span>
                  </span>
                </li>
              );
            })}
            {drop && (
              <li className={cx(styles.summaryItem, styles.dropItem)}>
                <span className={styles.dropThumb} aria-hidden="true">
                  <CardBackPreview slug={drop.slug} width="100%" animated={false} />
                </span>
                <span className={styles.summaryName}>{drop.name}</span>
                <span className={styles.summaryMeta}>
                  <span className={styles.copyNew}>New card back</span>
                  {onCardBacks && (
                    <Button variant="plain" size="sm" onClick={onCardBacks}>
                      Equip
                    </Button>
                  )}
                </span>
              </li>
            )}
          </ul>
        </section>
      )}

      <div className={styles.bottom}>
        {summary && (
          <Button variant="cta" tone="violet" size="md" onClick={onCollection ?? onStore}>
            {onCollection ? 'To collection' : 'Back to the store'}
          </Button>
        )}
        {primaryLabel && (
          <Button variant="cta" tone={sealed || summary ? 'teal' : 'sapphire'} size="lg" onClick={onPrimary} loading={busy} className={styles.primary} disabled={loadingScene && sealed}>
            {primaryLabel}
          </Button>
        )}
        {summary && onCollection && (
          <Button variant="cta" tone="violet" size="md" onClick={onStore}>
            Store
          </Button>
        )}
      </div>

      {!summary && (
        <div className={styles.skip}>
          <Button variant="cta" tone="violet" size="sm" onClick={onSkip}>
            Skip
          </Button>
        </div>
      )}

      {loadingScene && (
        <div className={styles.loading} role="status">
          <Spinner />
          <span className="v2-visually-hidden">Preparing the pack…</span>
        </div>
      )}

      {/* What a screen reader hears as cards are revealed; the cards themselves are in the canvas. */}
      <p className="v2-visually-hidden" aria-live="polite">
        {announce}
      </p>
      {!summary && !sealed && (
        <ol className="v2-visually-hidden" aria-label="Cards">
          {order.map((slot, pos) => (
            <li key={slot}>{phase === 'backDrop' || props.allRevealed ? `${cards[slot].name}, ${cards[slot].rarity}` : `Card ${pos + 1}: press ${pos + 1} to flip`}</li>
          ))}
        </ol>
      )}
    </div>
  );
}
