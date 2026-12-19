import type { Side } from '../../../domain/types';
import { heroPosition } from '../../layout/boardLayout';

/**
 * Secrets flank their hero at medallion mid-height, clear of the wings (span ±2.12) and the
 * hero power socket (review H4; reference: two eye diamonds left, one right). Further secrets
 * alternate outward.
 */
const SLOTS_X = [-2.6, -3.3, 2.75, 3.45, -4.0] as const;

export function secretPosition(side: Side, index: number): [number, number, number] {
  const [hx, , hz] = heroPosition(side);
  const dx = SLOTS_X[index % SLOTS_X.length] + Math.floor(index / SLOTS_X.length) * -0.7;
  // A small stagger so neighbours read as separate pieces.
  const dz = (index % 2 === 0 ? 0 : 0.18) * (side === 'self' ? -1 : 1);
  return [hx + dx, 0.32, hz + dz];
}
