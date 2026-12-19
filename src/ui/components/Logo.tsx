import logoUrl from '../art/logo.webp';
import glowUrl from '../art/logo-glow.webp';
import { cx } from '../cx';
import styles from './Logo.module.css';

export interface LogoProps {
  /** Width in CSS units (default 720 design px, as in menu.png). */
  width?: string;
  /** Soft arcane glow behind the wordmark (menu). */
  glow?: boolean;
  className?: string;
}

/** The MYSTERIA wordmark (the only UI text baked into art). */
export function Logo({ width, glow = true, className }: LogoProps) {
  return (
    <span className={cx(styles.logo, className)} style={width ? { width } : undefined}>
      {glow && <img className={styles.glow} src={glowUrl} alt="" aria-hidden="true" draggable={false} />}
      <img className={styles.mark} src={logoUrl} alt="Mysteria" draggable={false} />
    </span>
  );
}
