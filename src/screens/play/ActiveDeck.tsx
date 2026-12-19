import { deckSize } from '../../data';
import type { Deck, HeroDef } from '../../data/types';
import { getHeroPortraitUrl } from '../../lib/cardAssets';
import { AvatarBadge } from '../../ui/components/AvatarBadge';
import { Skeleton } from '../../ui/components/Skeleton';
import { ROUTES } from '../menu/nav';
import { RouteLink } from '../menu/RouteLink';
import styles from './Play.module.css';

/** "You play with": hero portrait, deck name and size, and the way to change it. */
export function ActiveDeck({ deck, hero, loading }: { deck: Deck | null; hero: HeroDef | null; loading: boolean }) {
  if (loading && !deck) {
    return (
      <div className={styles.deck} aria-busy="true">
        <Skeleton shape="round" className={styles.deckSkeletonAvatar} />
        <Skeleton shape="text" lines={2} className={styles.deckSkeletonText} />
      </div>
    );
  }
  return (
    <div className={styles.deck}>
      <AvatarBadge imageUrl={hero ? getHeroPortraitUrl(hero.image) : undefined} name={hero?.name ?? 'Your hero'} level={null} size="sm" />
      <div className={styles.deckText}>
        <span className={styles.deckLabel}>You play with</span>
        <span className={styles.deckName}>{deck ? deck.name : 'No active deck'}</span>
        <span className={styles.deckMeta}>
          {hero?.name ?? 'Hero'}
          {deck ? ` · ${deckSize(deck.cards)} cards` : ''}
        </span>
      </div>
      <RouteLink to={ROUTES.decks} className={styles.deckChange}>
        {deck ? 'Change deck' : 'Choose a deck'}
      </RouteLink>
    </div>
  );
}
