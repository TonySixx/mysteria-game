import { useMyGold } from '../../../data/react/hooks';
import { GoldCounter, Skeleton } from '../../../ui';
import { PHONE_PORTRAIT, useMediaQuery } from './useMediaQuery';
import styles from './HeaderGold.module.css';

function Gold({ size }: { size: 'md' | 'sm' }) {
  const gold = useMyGold();
  return (
    <span data-gold-anchor="">
      {gold.data === undefined ? <Skeleton width="max(120px, calc(220 * var(--u)))" height="max(40px, calc(61 * var(--u)))" shape="round" /> : <GoldCounter amount={gold.data} size={size} />}
    </span>
  );
}

/**
 * The player's gold for the screen header (menu.png top right). Carries `data-gold-anchor` so
 * reward animations can fly coins to it. On portrait phones the header has no room next to the
 * title, so it renders nothing there and `PhoneGold` shows the gold under the header (review M12).
 */
export function HeaderGold() {
  const phone = useMediaQuery(PHONE_PORTRAIT);
  return phone ? null : <Gold size="md" />;
}

/** The gold under the header on portrait phones; nothing elsewhere. Put it first in the body. */
export function PhoneGold() {
  const phone = useMediaQuery(PHONE_PORTRAIT);
  return phone ? (
    <div className={styles.phone}>
      <Gold size="sm" />
    </div>
  ) : null;
}
