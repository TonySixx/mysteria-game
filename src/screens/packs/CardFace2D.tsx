import type { CSSProperties } from 'react';
import { getCardArtUrlOrPlaceholder } from '../../lib/cardAssets';
import { RarityGem } from '../../ui/components/RarityGem';
import { StatGem } from '../../ui/components/StatGem';
import { cx } from '../../ui/cx';
import type { SceneCard } from '../../scene/packOpening/types';
import { copyLabel } from './openingCards';
import styles from './CardFace2D.module.css';

export interface CardFace2DProps {
  card: SceneCard;
  /** CSS width; the card keeps 5:7. */
  width?: string;
  /** Show the NEW / n-th copy ribbon. */
  marker?: boolean;
  className?: string;
}

/** The face of a pack card in 2D (no-WebGL opening and the summary list): frame by rarity, art, gems, name. */
export function CardFace2D({ card, width, marker = true, className }: CardFace2DProps) {
  const art = getCardArtUrlOrPlaceholder(card.art, 512);
  return (
    <div className={cx(styles.card, styles[card.rarity], className)} style={width ? ({ '--w': width } as CSSProperties) : undefined}>
      <div className={styles.artWindow}>
        <img src={art} alt="" draggable={false} loading="lazy" />
      </div>
      <StatGem kind="mana" value={card.manaCost} className={styles.mana} size="26%" />
      <div className={styles.ribbon}>
        <span className={styles.name}>{card.name}</span>
      </div>
      <RarityGem rarity={card.rarity} className={styles.rarity} size="11%" />
      {card.type === 'unit' && card.attack !== null && <StatGem kind="attack" value={card.attack} className={styles.attack} size="24%" />}
      {card.type === 'unit' && card.health !== null && <StatGem kind="health" value={card.health} className={styles.health} size="24%" />}
      {card.type !== 'unit' && <span className={styles.kind}>{card.type === 'spell' ? 'Spell' : 'Secret'}</span>}
      {marker && <span className={cx(styles.marker, card.isNew ? styles.new : styles.copy)}>{copyLabel(card)}</span>}
    </div>
  );
}
