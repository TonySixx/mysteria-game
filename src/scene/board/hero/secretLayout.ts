import type { Side } from '../../../domain/types';
import { heroPosition } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';

/** Where secret `i` of `side` floats: an arc beside the hero (reference: violet diamonds). */
export function secretPosition(side: Side, index: number): [number, number, number] {
  const [hx, , hz] = heroPosition(side);
  const r = HERO.diameter / 2 + 0.55;
  // Left of the hero, fanning upward: first one closest to the portrait.
  const angle = Math.PI * (0.92 + index * 0.17);
  return [hx + Math.cos(angle) * r * 1.05, 0.5, hz - Math.sin(angle) * r * 0.55 * (side === 'self' ? 1 : -1)];
}
