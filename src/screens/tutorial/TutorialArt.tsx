import { HERO_MAX_HEALTH } from '../../domain/constants';
import { getCardArtUrl, getHeroPortraitUrl, getPackImageUrl } from '../../lib/cardAssets';
import { AvatarBadge } from '../../ui/components/AvatarBadge';
import { CountBadge } from '../../ui/components/CountBadge';
import { GoldCounter } from '../../ui/components/GoldCounter';
import { Icon } from '../../ui/components/Icon';
import { Logo } from '../../ui/components/Logo';
import { ManaBar } from '../../ui/components/ManaBar';
import { StatGem } from '../../ui/components/StatGem';
import styles from './Tutorial.module.css';

export type TutorialArtId = 'welcome' | 'deck' | 'start' | 'battle' | 'rewards' | 'leaderboard' | 'ready';

function CardTile({ art, url: given, tilt = 0, className }: { art?: string; url?: string; tilt?: number; className?: string }) {
  const url = given ?? (art ? getCardArtUrl(art, 512) : undefined);
  return (
    <span className={`${styles.card} ${className ?? ''}`} style={{ ['--tilt' as string]: `${tilt}deg` }}>
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </span>
  );
}

function Portrait({ hero, label }: { hero: string; label?: string }) {
  return (
    <span className={styles.portrait}>
      <AvatarBadge imageUrl={getHeroPortraitUrl(hero, 512)} name={label ?? hero} level={null} size="lg" />
      {label && <span className={styles.portraitName}>{label}</span>}
    </span>
  );
}

/** Illustrations of the tutorial steps, built from the game's own art and kit pieces (decorative). */
export function TutorialArt({ id }: { id: TutorialArtId }) {
  switch (id) {
    case 'welcome':
      return (
        <div className={styles.art}>
          <Logo className={styles.artLogo} glow={false} />
        </div>
      );
    case 'deck':
      return (
        <div className={`${styles.art} ${styles.fan}`}>
          <CardTile art="arcane-wisp" tilt={-14} />
          <CardTile art="battle-mage" tilt={0} className={styles.front} />
          <CardTile art="crystal-guardian" tilt={14} />
          <CountBadge count={30} tone="gold" className={styles.deckCount} label="30 cards" />
        </div>
      );
    case 'start':
      return (
        <div className={`${styles.art} ${styles.versus}`}>
          <Portrait hero="seer" label="You" />
          <span className={styles.vs}>VS</span>
          <Portrait hero="warrior" label="Opponent" />
        </div>
      );
    case 'battle':
      return (
        <div className={`${styles.art} ${styles.battle}`}>
          <div className={styles.battleHero}>
            <Portrait hero="mage" />
            <StatGem kind="health" value={HERO_MAX_HEALTH} className={styles.heroHealth} />
          </div>
          <CardTile art="charging-knight" className={styles.battleCard} />
          <ManaBar current={3} max={3} className={styles.mana} />
        </div>
      );
    case 'rewards':
      return (
        <div className={`${styles.art} ${styles.rewards}`}>
          <CardTile url={getPackImageUrl('basic', 512)} className={styles.pack} />
          <GoldCounter amount={1250} animate={false} size="lg" />
        </div>
      );
    case 'leaderboard':
      return (
        <div className={`${styles.art} ${styles.podium}`}>
          {[2, 1, 3].map((place) => (
            <span key={place} className={styles.step} data-place={place}>
              {place === 1 && <Icon name="crown" tone="gold" className={styles.crown} />}
              <CountBadge count={place} tone={place === 1 ? 'gold' : 'teal'} />
            </span>
          ))}
        </div>
      );
    case 'ready':
      return (
        <div className={`${styles.art} ${styles.ready}`}>
          <Icon name="sparkle" tone="gold" className={styles.sparkleA} />
          <Portrait hero="seer" />
          <Icon name="sparkle" tone="gold" className={styles.sparkleB} />
        </div>
      );
  }
}
