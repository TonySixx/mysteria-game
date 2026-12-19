import type { CSSProperties } from 'react';
import goldGem from '../../../ui/art/gem-gold.webp';
import sapphireGem from '../../../ui/art/gem-sapphire.webp';
import silverGem from '../../../ui/art/gem-silver.webp';
import tealGem from '../../../ui/art/gem-teal.webp';
import violetGem from '../../../ui/art/gem-violet.webp';
import ornamentUrl from '../../../ui/art/ornament.webp';
import discUrl from '../../../ui/art/round-violet.webp';
import { cx } from '../../../ui';
import { rankStanding, type RankTier } from './rankTier';
import styles from './RankEmblem.module.css';

const GEMS: Readonly<Record<RankTier['gem'], string>> = { silver: silverGem, teal: tealGem, sapphire: sapphireGem, violet: violetGem, gold: goldGem };

export interface RankEmblemProps {
  /** Rank points from the server (`Profile.rank`). */
  points: number;
  /** CSS length of the emblem width. */
  size: string;
  className?: string;
}

/** Gilded medal with the tier crystal (silver → teal → sapphire → amethyst → sun gold) under a crescent crest. */
export function RankEmblem({ points, size, className }: RankEmblemProps) {
  const { tier } = rankStanding(points);
  return (
    <span className={cx(styles.emblem, className)} data-tier={tier.id} style={{ '--size': size } as CSSProperties} role="img" aria-label={`${tier.name} rank emblem`}>
      <span className={styles.rays} aria-hidden="true" />
      <img className={styles.disc} src={discUrl} alt="" draggable={false} />
      <span className={styles.glow} aria-hidden="true" />
      <img className={styles.gem} src={GEMS[tier.gem]} alt="" draggable={false} />
      <img className={styles.crest} src={ornamentUrl} alt="" draggable={false} />
    </span>
  );
}
