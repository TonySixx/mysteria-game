import mana from '../art/hex-mana.webp';
import attack from '../art/hex-attack.webp';
import health from '../art/hex-health.webp';
import { cx } from '../cx';
import styles from './StatGem.module.css';

const ART = { mana, attack, health } as const;
const NAMES = { mana: 'Mana cost', attack: 'Attack', health: 'Health' } as const;

export interface StatGemProps {
  kind: 'mana' | 'attack' | 'health';
  value: number | string;
  /** Changed from the base value: green = better, red = worse (PARITY 40/41). */
  delta?: 'up' | 'down' | null;
  /** CSS width (default 48 design px). */
  size?: number | string;
  className?: string;
}

/** Hexagonal stat gem with a Lilita number: cyan mana, amber attack, ruby health. */
export function StatGem({ kind, value, delta, size, className }: StatGemProps) {
  return (
    <span
      className={cx(styles.gem, delta === 'up' && styles.up, delta === 'down' && styles.down, className)}
      style={size !== undefined ? { width: size } : undefined}
      role="img"
      aria-label={`${NAMES[kind]} ${value}`}
    >
      <img src={ART[kind]} alt="" draggable={false} />
      <span aria-hidden="true">{value}</span>
    </span>
  );
}
