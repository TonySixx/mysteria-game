import { cx } from '../../../ui/cx';
import { MANA_BUCKETS, manaBucketLabel } from './cardModel';
import styles from './ManaCurve.module.css';

export interface ManaCurveProps {
  /** Copies per bucket 0–6, 7+. */
  curve: readonly number[];
  /** `chart`: labelled bars with counts (deck panel); `spark`: tiny bars (deck tiles). */
  variant?: 'chart' | 'spark';
  className?: string;
}

const describe = (curve: readonly number[]) =>
  `Mana curve: ${MANA_BUCKETS.map((b) => `${curve[b] ?? 0} at ${manaBucketLabel(b)}`).join(', ')}`;

/** Crystal bar chart of a deck's mana costs; bar heights animate (scaleY) when cards change. */
export function ManaCurve({ curve, variant = 'chart', className }: ManaCurveProps) {
  const peak = Math.max(variant === 'chart' ? 6 : 4, ...curve);
  return (
    <div className={cx(styles.curve, styles[variant], className)} role="img" aria-label={describe(curve)}>
      {MANA_BUCKETS.map((b) => {
        const n = curve[b] ?? 0;
        return (
          <span key={b} className={cx(styles.col, n === 0 && styles.zero)} aria-hidden="true">
            {variant === 'chart' && <span className={styles.count}>{n > 0 ? n : ''}</span>}
            <span className={styles.track}>
              <span className={styles.bar} style={{ transform: `scaleY(${n / peak})` }} />
            </span>
            {variant === 'chart' && <span className={styles.label}>{manaBucketLabel(b)}</span>}
          </span>
        );
      })}
    </div>
  );
}
