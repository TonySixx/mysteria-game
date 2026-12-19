import heroUrl from '../../assets/images/seer-hero.png';
import { AvatarBadge } from '../components/AvatarBadge';
import { Button } from '../components/Button';
import { GoldCounter } from '../components/GoldCounter';
import { IconButton } from '../components/IconButton';
import { Logo } from '../components/Logo';
import styles from './HomeMock.module.css';

/**
 * UI layer of references/C/menu.png rebuilt from the components, over the painted backdrop, for
 * like-for-like screenshots (`?v2=1&dev=ui&view=home`). PLAY ONLINE is forced into its hover
 * state as in the reference. The real home screen belongs to WP-MENUS-A.
 */
export function HomeMock({ forceHover = true }: { forceHover?: boolean }) {
  return (
    <div className={styles.home}>
      <div className={styles.menu}>
        <Logo className={styles.logo} />
        <nav className={styles.buttons} aria-label="Main menu">
          <div className={styles.primary}>
            <Button variant="menu" size="lg" tone="teal">
              Play vs AI
            </Button>
            <Button variant="menu" size="lg" tone="teal" forceState={forceHover ? 'hover' : undefined}>
              Play Online
            </Button>
          </div>
          <div className={styles.secondary}>
            <Button variant="menu" size="md" tone="violet">
              Deck Builder
            </Button>
            <Button variant="menu" size="md" tone="violet">
              Card Store
            </Button>
            <Button variant="menu" size="md" tone="violet">
              Profile
            </Button>
            <Button variant="menu" size="md" tone="violet">
              Leaderboard
            </Button>
          </div>
        </nav>
      </div>
      <div className={styles.top}>
        <GoldCounter amount={1250} animate={false} />
        <AvatarBadge imageUrl={heroUrl} name="Seer" level={7} />
      </div>
      <div className={styles.bottom}>
        <IconButton icon="gear" label="Settings" />
        <IconButton icon="sound" label="Sound" />
      </div>
    </div>
  );
}
