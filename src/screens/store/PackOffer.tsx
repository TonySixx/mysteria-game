import { useId, useState } from 'react';
import type { CardPack } from '../../data';
import { RARITY_LABELS } from '../../ui/tokens';
import { Button } from '../../ui/components/Button';
import { Panel } from '../../ui/components/Panel';
import { RarityChip } from '../../ui/components/RarityGem';
import { Segmented } from '../../ui/components/Segmented';
import { cx } from '../../ui/cx';
import coinUrl from '../../ui/art/coin.webp';
import { packArtUrl, type PackVariant } from '../packs/packVariant';
import { oddsPercentages, type PackContents } from './odds';
import styles from './PackOffer.module.css';

const QUANTITIES = [1, 3, 5] as const;
export type Quantity = (typeof QUANTITIES)[number];

const format = new Intl.NumberFormat('en-US');

export interface PackOfferProps {
  pack: CardPack;
  variant: PackVariant;
  contents: PackContents;
  /** The player's gold (server value); null while unknown — the server decides anyway. */
  gold: number | null;
  /** This offer is being bought right now. */
  busy: boolean;
  /** Some purchase is running (every buy button waits). */
  locked: boolean;
  /** "Buying pack 2 of 3…" while busy. */
  progress: { done: number; total: number } | null;
  /** The player can still get an epic card back from packs (2.0 backend only). */
  backDropHint: boolean;
  /** Last failure of this offer (plain text from the data layer). */
  error: string | null;
  onBuy: (quantity: Quantity) => void;
  /** Link to a place to earn gold (challenges); omitted when that screen does not exist yet. */
  onEarnGold?: () => void;
}

/** One pack on the store shelf: art, name, contents & odds, quantity, price and "Buy & open". */
export function PackOffer({ pack, variant, contents, gold, busy, locked, progress, backDropHint, error, onBuy, onEarnGold }: PackOfferProps) {
  const [quantity, setQuantity] = useState<Quantity>(1);
  const headingId = useId();
  const statusId = useId();
  const total = pack.price * quantity;
  const missing = gold === null ? 0 : Math.max(0, total - gold);
  const short = missing > 0;
  const percentages = contents.odds ? oddsPercentages(contents.odds) : [];

  return (
    <Panel as="article" variant="ornate" padding="md" className={cx(styles.offer, styles[variant])} aria-labelledby={headingId} aria-busy={busy || undefined}>
      <div className={styles.stage} aria-hidden="true">
        <span className={styles.halo} />
        <img className={styles.art} src={packArtUrl(variant)} alt="" draggable={false} />
        <span className={styles.plinth} />
      </div>

      <h2 id={headingId} className={styles.name}>
        {pack.name}
      </h2>
      <p className={styles.lead}>
        <span className={styles.count}>{contents.cardCount} cards</span>
        {pack.description && <span className={styles.description}>{pack.description}</span>}
      </p>

      <details className={styles.odds}>
        <summary className={styles.oddsToggle}>Contents &amp; odds</summary>
        <div className={styles.oddsBody}>
          <p>
            {contents.guaranteed
              ? `1 card is always ${RARITY_LABELS[contents.guaranteed]}.`
              : pack.description || `${contents.cardCount} cards per pack.`}
          </p>
          {percentages.length > 0 ? (
            <>
              <p className={styles.oddsLabel}>Each of the other {contents.cardCount - 1} cards:</p>
              <ul className={styles.oddsList}>
                {percentages.map((p) => (
                  <li key={p.rarity}>
                    <RarityChip rarity={p.rarity} />
                    <span className={styles.percent}>{p.belowOne ? '< 1 %' : `${p.percent} %`}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className={styles.muted}>The chances per rarity are not published for this pack yet.</p>
          )}
          {backDropHint && <p className={styles.backHint}>Every pack can also drop an epic card back you don&apos;t own yet.</p>}
          <p className={styles.muted}>Duplicates stay in your collection.</p>
        </div>
      </details>

      <div className={styles.buyRow}>
        <Segmented<Quantity>
          className={styles.quantity}
          label={<span className="v2-visually-hidden">Packs</span>}
          value={quantity}
          onChange={setQuantity}
          options={QUANTITIES.map((q) => ({ value: q, label: `×${q}`, disabled: locked }))}
        />
        <div className={styles.price} aria-describedby={statusId}>
          <img src={coinUrl} alt="" className={styles.coin} draggable={false} />
          <span className={cx(styles.amount, short && styles.short)}>{format.format(total)}</span>
          <span className="v2-visually-hidden">gold</span>
        </div>
      </div>

      <Button
        variant="cta"
        tone="teal"
        size="md"
        fullWidth
        className={styles.buy}
        loading={busy}
        disabled={(locked && !busy) || short}
        aria-describedby={statusId}
        onClick={() => onBuy(quantity)}
      >
        {quantity === 1 ? 'Buy & open' : `Buy ${quantity} & open`}
      </Button>

      <div id={statusId} className={styles.status} role="status" aria-live="polite">
        {busy && progress ? (
          <span>{progress.total > 1 ? `Buying pack ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : 'Buying…'}</span>
        ) : error ? (
          <span className={styles.error}>{error}</span>
        ) : short ? (
          <span className={styles.need}>
            You need {format.format(missing)} more gold.
            {onEarnGold && (
              <>
                {' '}
                <Button variant="plain" size="sm" className={styles.earn} onClick={onEarnGold}>
                  Earn gold in Challenges
                </Button>
              </>
            )}
          </span>
        ) : gold !== null ? (
          <span className={styles.muted}>{format.format(gold - total)} gold left after buying</span>
        ) : null}
      </div>
    </Panel>
  );
}
