import ringUrl from '../art/avatar-ring.webp';
import hexUrl from '../art/level-hex.webp';
import { cx } from '../cx';
import styles from './AvatarBadge.module.css';

export interface AvatarBadgeProps {
  /** Portrait URL (hero art); without it a neutral silhouette is shown. */
  imageUrl?: string | null;
  /** Player name for the accessible label. */
  name: string;
  /** Number or short text in the gem: a level ("7"), rank points ("1225", "12 480"). Three or
   *  more characters switch to a wide hex plate. */
  level?: number | string | null;
  /** Word for the accessible label ("level 7", "rank 1225"). Default "level". */
  levelLabel?: string;
  size?: 'lg' | 'md' | 'sm';
  className?: string;
}

/** Round portrait in a gilded ring with a teal hexagonal level gem (menu.png top-right). */
export function AvatarBadge({ imageUrl, name, level, levelLabel = 'level', size = 'md', className }: AvatarBadgeProps) {
  const text = level == null ? '' : String(level);
  const label = text ? `${name}, ${levelLabel} ${text}` : name;
  const wide = text.length >= 3;
  return (
    <span className={cx(styles.badge, styles[size], className)} role="img" aria-label={label}>
      <span className={styles.portrait}>{imageUrl ? <img src={imageUrl} alt="" draggable={false} /> : <span className={styles.silhouette} />}</span>
      <img className={styles.ring} src={ringUrl} alt="" draggable={false} />
      {text && !wide && (
        <span className={styles.level}>
          <img src={hexUrl} alt="" draggable={false} />
          <span>{text}</span>
        </span>
      )}
      {wide && (
        <span className={cx(styles.plate, text.length >= 5 && styles.long)}>
          <span>{text}</span>
        </span>
      )}
    </span>
  );
}
