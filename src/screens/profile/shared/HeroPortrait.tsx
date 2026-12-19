import type { CSSProperties, ReactNode } from 'react';
import ringUrl from '../../../ui/art/avatar-ring.webp';
import { cx } from '../../../ui';
import { heroAccent, heroPortraitUrl, type HeroArtSize } from './heroArt';
import styles from './HeroPortrait.module.css';

export interface HeroPortraitProps {
  /** `HeroDef.image` key; `null` shows the empty seal (no hero chosen / unknown). */
  image: string | null | undefined;
  /** CSS length of the medallion's diameter. */
  size: string;
  /** Accessible name; omit when the surrounding control names it (decorative). */
  label?: string;
  /** Soft aura in the hero's colour behind the ring. */
  aura?: boolean;
  /** Art variant hint for large medallions. */
  artSize?: HeroArtSize;
  /** Overlays inside the medallion (badges). */
  children?: ReactNode;
  className?: string;
}

/** Round hero portrait in the gilded avatar ring (menu.png top-right), tinted by the hero's element. */
export function HeroPortrait({ image, size, label, aura = false, artSize = 256, children, className }: HeroPortraitProps) {
  const url = heroPortraitUrl(image, artSize);
  const style = { '--size': size, '--accent': heroAccent(image) } as CSSProperties;
  return (
    <span className={cx(styles.portrait, aura && styles.aura, className)} style={style} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className={styles.window}>{url ? <img src={url} alt="" draggable={false} decoding="async" /> : <span className={styles.empty} />}</span>
      <img className={styles.ring} src={ringUrl} alt="" draggable={false} />
      {children}
    </span>
  );
}
