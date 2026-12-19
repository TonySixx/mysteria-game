import ringUrl from '../art/avatar-ring.webp';
import hexUrl from '../art/level-hex.webp';
import { cx } from '../cx';
import styles from './AvatarBadge.module.css';

export interface AvatarBadgeProps {
  /** Portrait URL (hero art); without it a neutral silhouette is shown. */
  imageUrl?: string | null;
  /** Player name for the accessible label. */
  name: string;
  level?: number | null;
  size?: 'lg' | 'md' | 'sm';
  className?: string;
}

/** Round portrait in a gilded ring with a teal hexagonal level gem (menu.png top-right). */
export function AvatarBadge({ imageUrl, name, level, size = 'md', className }: AvatarBadgeProps) {
  const label = level != null ? `${name}, level ${level}` : name;
  return (
    <span className={cx(styles.badge, styles[size], className)} role="img" aria-label={label}>
      <span className={styles.portrait}>{imageUrl ? <img src={imageUrl} alt="" draggable={false} /> : <span className={styles.silhouette} />}</span>
      <img className={styles.ring} src={ringUrl} alt="" draggable={false} />
      {level != null && (
        <span className={styles.level}>
          <img src={hexUrl} alt="" draggable={false} />
          <span>{level}</span>
        </span>
      )}
    </span>
  );
}
