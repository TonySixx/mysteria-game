import { cx } from '../cx';
import styles from './ManaBar.module.css';

export interface ManaBarProps {
  current: number;
  max: number;
  /** Slots drawn (game cap); default 10. */
  slots?: number;
  /** Crystals about to be spent (hovered card cost) glow differently. */
  preview?: number;
  className?: string;
}

/** Battle HUD mana rail: a row of crystals in a gilded capsule plus "7/10" (battlefield.png). */
export function ManaBar({ current, max, slots = 10, preview = 0, className }: ManaBarProps) {
  return (
    <div className={cx(styles.bar, className)} role="img" aria-label={`Mana ${current} of ${max}`}>
      <span className={styles.rail} aria-hidden="true">
        {Array.from({ length: slots }, (_, i) => {
          const state = i < current - preview ? 'full' : i < current ? 'preview' : i < max ? 'spent' : 'locked';
          return <span key={i} className={cx(styles.crystal, styles[state])} />;
        })}
      </span>
      <span className={styles.count} aria-hidden="true">
        {current}/{max}
      </span>
    </div>
  );
}
