import silver from '../art/gem-silver.webp';
import sapphire from '../art/gem-sapphire.webp';
import amethyst from '../art/gem-violet.webp';
import sunGold from '../art/gem-gold.webp';
import { cx } from '../cx';
import { RARITY_LABELS, type Rarity } from '../tokens';
import styles from './RarityGem.module.css';

const GEMS: Record<Rarity, string> = { common: silver, uncommon: silver, rare: sapphire, epic: amethyst, legendary: sunGold };

export interface RarityGemProps {
  rarity: Rarity;
  size?: number | string;
  className?: string;
}

/** Faceted rarity crystal: silver / sapphire / amethyst / sun gold (style bible palette). */
export function RarityGem({ rarity, size, className }: RarityGemProps) {
  return (
    <img
      className={cx(styles.gem, className)}
      src={GEMS[rarity]}
      alt={RARITY_LABELS[rarity]}
      title={RARITY_LABELS[rarity]}
      draggable={false}
      style={size !== undefined ? { height: size } : undefined}
    />
  );
}

export interface RarityChipProps {
  rarity: Rarity;
  className?: string;
}

/** Rarity gem + its name: colour is never the only cue (colour-blind safe). */
export function RarityChip({ rarity, className }: RarityChipProps) {
  return (
    <span className={cx(styles.chip, styles[rarity], className)}>
      <img src={GEMS[rarity]} alt="" draggable={false} />
      <span>{RARITY_LABELS[rarity]}</span>
    </span>
  );
}
