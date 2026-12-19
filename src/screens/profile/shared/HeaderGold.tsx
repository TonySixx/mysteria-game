import { useMyGold } from '../../../data/react/hooks';
import { GoldCounter, Skeleton } from '../../../ui';

/**
 * The player's gold for the screen header (menu.png top right). Carries `data-gold-anchor` so
 * reward animations can fly coins to it.
 */
export function HeaderGold() {
  const gold = useMyGold();
  return (
    <span data-gold-anchor="">
      {gold.data === undefined ? <Skeleton width="max(120px, calc(220 * var(--u)))" height="max(40px, calc(61 * var(--u)))" shape="round" /> : <GoldCounter amount={gold.data} />}
    </span>
  );
}
