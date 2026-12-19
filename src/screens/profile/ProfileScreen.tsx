import { useState } from 'react';
import { back, navigate } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import type { HeroDef, Profile } from '../../data';
import { useHeroes, useMyProfile } from '../../data/react/hooks';
import { ACCOUNT_DELETION_MAILTO, CONTACT_EMAIL, LEGAL_PAGE_PATHS } from '../../legal';
import { catalogueEntry, resolveCardBackSlug } from '../../scene/cardBacks/catalog';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import { Button, Icon, Modal, Panel, ProgressBar, RarityChip, ScreenFrame, Skeleton } from '../../ui';
import { MatchHistory } from './MatchHistory';
import { WIN_RATE_MIN_GAMES_FALLBACK } from './shared/dataExtras';
import { formatDate, formatNumber, formatRate, profileWinRate } from './shared/format';
import { HeaderGold, PhoneGold } from './shared/HeaderGold';
import { HeroPortrait } from './shared/HeroPortrait';
import { RankEmblem } from './shared/RankEmblem';
import { rankStanding } from './shared/rankTier';
import { UsernameDialog } from './UsernameDialog';
import styles from './ProfileScreen.module.css';

function RankBlock({ points }: { points: number }) {
  const standing = rankStanding(points);
  return (
    <div className={styles.rank}>
      <RankEmblem points={points} size="max(72px, calc(150 * var(--u)))" />
      <div className={styles.rankText}>
        <span className={styles.tier}>{standing.tier.name}</span>
        <span className={styles.points}>
          <span className={styles.pointsValue}>{formatNumber(points)}</span> rank points
        </span>
        {standing.next ? (
          <ProgressBar
            size="sm"
            tone="gold"
            value={standing.progress}
            max={1}
            label={`Progress to ${standing.next.name}`}
            className={styles.rankBar}
          />
        ) : null}
        <span className={styles.rankHint}>{standing.next ? `${formatNumber(standing.toNext)} to ${standing.next.name}` : 'Highest rank'}</span>
      </div>
    </div>
  );
}

function CardBackBlock({ cardBackId }: { cardBackId: number }) {
  const entry = catalogueEntry(resolveCardBackSlug(cardBackId));
  return (
    <div className={styles.back}>
      <CardBackPreview slug={entry.slug} width="max(64px, calc(112 * var(--u)))" />
      <div className={styles.backText}>
        <span className={styles.label}>Card back</span>
        <span className={styles.backName}>{entry.name}</span>
        <RarityChip rarity={entry.rarity} />
        <Button variant="plain" size="sm" className={styles.link} onClick={() => navigate('cosmetics.cardBacks')}>
          Card back collection <Icon name="chevronRight" />
        </Button>
      </div>
    </div>
  );
}

function Identity({ profile, hero, heroesLoading }: { profile: Profile; hero: HeroDef | null; heroesLoading: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const since = formatDate(profile.createdAt);
  return (
    <Panel variant="ornate" padding="lg" className={styles.identity} aria-label="Player">
      <div className={styles.who}>
        <button type="button" className={styles.portraitButton} onClick={() => navigate('profile.heroes')} aria-label={hero ? `Hero: ${hero.name}. Change hero` : 'Choose your hero'}>
          <HeroPortrait image={hero?.image ?? null} size="max(96px, calc(196 * var(--u)))" aura artSize={512} />
          <span className={styles.portraitCta} aria-hidden="true">
            <Icon name="user" /> {hero ? 'Change' : 'Choose'}
          </span>
        </button>
        <div className={styles.nameBlock}>
          <h2 className={styles.username}>
            <bdi>{profile.username}</bdi>
          </h2>
          <span className={styles.heroName}>{heroesLoading ? <Skeleton shape="text" width="8em" /> : hero ? hero.name : 'No hero chosen yet'}</span>
          {since && <span className={styles.since}>Playing since {since}</span>}
          <Button variant="plain" size="sm" className={styles.link} onClick={() => setRenaming(true)}>
            Change name
          </Button>
        </div>
      </div>
      <div className={styles.divider} aria-hidden="true" />
      <RankBlock points={profile.rank} />
      <div className={styles.divider} aria-hidden="true" />
      <CardBackBlock cardBackId={profile.cardBackId} />
      {renaming && <UsernameDialog open current={profile.username} onClose={() => setRenaming(false)} />}
    </Panel>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={styles.stat}>
      <dt className={styles.statLabel}>{label}</dt>
      <dd className={styles.statValue}>{value}</dd>
      {note && <dd className={styles.statNote}>{note}</dd>}
    </div>
  );
}

function Stats({ profile }: { profile: Profile }) {
  const rate = profileWinRate(profile.wins, profile.totalGames, WIN_RATE_MIN_GAMES_FALLBACK);
  const missing = Math.max(0, WIN_RATE_MIN_GAMES_FALLBACK - profile.totalGames);
  return (
    <Panel variant="plain" padding="md" className={styles.statsPanel} aria-label="Statistics">
      <dl className={styles.stats}>
        <Stat label="Wins" value={formatNumber(profile.wins)} />
        <Stat label="Losses" value={formatNumber(profile.losses)} />
        <Stat label="Draws" value={formatNumber(profile.draws)} />
        <Stat label="Games" value={formatNumber(profile.totalGames)} />
        <Stat label="Win rate" value={rate === null ? '—' : formatRate(rate)} note={rate === null ? `after ${missing} more ${missing === 1 ? 'game' : 'games'}` : undefined} />
      </dl>
      <p className={styles.statsHint}>Online games only — games against the AI never change your rank or record.</p>
    </Panel>
  );
}

function AccountDeletion() {
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.account}>
      <Button variant="plain" size="sm" className={styles.quiet} onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Delete account"
        size="sm"
        actions={
          <>
            <Button variant="cta" tone="violet" size="sm" onClick={() => setOpen(false)}>
              Keep my account
            </Button>
            <Button variant="cta" tone="ruby" size="sm" onClick={() => window.location.assign(ACCOUNT_DELETION_MAILTO)}>
              Write the e-mail
            </Button>
          </>
        }
      >
        <div className={styles.deleteText}>
          <p>There is no delete button in the game yet, so account deletion works by e-mail. Write to {CONTACT_EMAIL} from the address you play with, and we delete the account within one month.</p>
          <p>
            Deletion is permanent: your login, profile, gold, cards, decks, challenges, card backs and match records are removed and cannot be restored. Details are in the{' '}
            <a href={LEGAL_PAGE_PATHS.privacy} target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </p>
        </div>
      </Modal>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className={styles.layout} aria-busy="true" aria-label="Loading profile">
      <Panel variant="ornate" padding="lg" className={styles.identity}>
        <div className={styles.who}>
          <Skeleton shape="round" width="max(96px, calc(230 * var(--u)))" height="max(96px, calc(230 * var(--u)))" />
          <div className={styles.nameBlock}>
            <Skeleton shape="text" width="10em" />
            <Skeleton shape="text" width="6em" />
          </div>
        </div>
        <Skeleton height="max(72px, calc(150 * var(--u)))" />
        <Skeleton height="max(90px, calc(160 * var(--u)))" />
      </Panel>
      <div className={styles.main}>
        <Skeleton height="max(80px, calc(150 * var(--u)))" />
        <Skeleton height="max(240px, calc(560 * var(--u)))" />
      </div>
    </div>
  );
}

/** Profile (PARITY 90): who you are, your rank, record, card back and match history. */
export default function ProfileScreen() {
  useAudioScene('menu');
  const profile = useMyProfile();
  const heroes = useHeroes();
  const heroList = heroes.data ?? [];
  const hero = profile.data?.heroId == null ? null : (heroList.find((h) => h.id === profile.data?.heroId) ?? null);

  let body;
  if (profile.data) {
    body = (
      <div className={styles.layout}>
        <div className={styles.side}>
          <Identity profile={profile.data} hero={hero} heroesLoading={heroes.loading} />
          <AccountDeletion />
        </div>
        <div className={styles.main}>
          <Stats profile={profile.data} />
          <MatchHistory heroes={heroList} />
        </div>
      </div>
    );
  } else if (profile.error) {
    body = (
      <Panel variant="ornate" padding="lg" className={styles.failed} role="alert">
        <Icon name="alert" size="2.2em" tone="gold" />
        <h2>We couldn't load your profile</h2>
        <p>{profile.error.message}</p>
        <Button variant="cta" icon={<Icon name="refresh" />} onClick={() => void profile.reload()}>
          Try again
        </Button>
      </Panel>
    );
  } else {
    body = <ProfileSkeleton />;
  }

  return (
    <ScreenFrame title="Profile" onBack={() => back('menu.home')} actions={<HeaderGold />} width="wide">
      <PhoneGold />
      {body}
    </ScreenFrame>
  );
}
