import { useEffect, useState, type MouseEvent } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { getServices, isClaimable, type CardBackCollection, type CardBackRef, type Challenge, type PlayerChallenge } from '../../data';
import { useChallengeBoard, useMyCardBacks } from '../../data/react/hooks';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import coinUrl from '../../ui/art/coin.webp';
import { Button, cx, EmptyState, Icon, Panel, ProgressBar, RarityChip, ScreenFrame, Skeleton, toastError } from '../../ui';
import { UnlockDialog } from '../cosmetics/UnlockDialog';
import { unlockText } from '../cosmetics/unlockText';
import { cardBackFeatures } from '../profile/shared/dataExtras';
import { formatCountdown, formatNumber } from '../profile/shared/format';
import { HeaderGold, PhoneGold } from '../profile/shared/HeaderGold';
import { playSound } from '../profile/shared/sound';
import { useNow } from '../profile/shared/useNow';
import { CoinBurst, type CoinBurstRequest } from './CoinBurst';
import styles from './ChallengesScreen.module.css';

const PERIOD_LABELS: Readonly<Record<'daily' | 'weekly' | 'none', string>> = { daily: 'Daily', weekly: 'Weekly', none: 'Anytime' };

function periodKey(challenge: Challenge): 'daily' | 'weekly' | 'none' {
  return challenge.resetPeriod ?? 'none';
}

function Reward({ gold }: { gold: number }) {
  return (
    <span className={styles.reward}>
      <img src={coinUrl} alt="" draggable={false} />
      {formatNumber(gold)}
      <span className="v2-visually-hidden"> gold</span>
    </span>
  );
}

function Tag({ challenge }: { challenge: Challenge }) {
  const key = periodKey(challenge);
  return <span className={cx(styles.tag, styles[key])}>{PERIOD_LABELS[key]}</span>;
}

/** A period ended but the server has not reset it yet: read again after 2 s, 5 s and 15 s (review M6). */
const RESET_RETRY_MS = [2000, 5000, 15_000] as const;

function Countdown({ entry, now, onRefresh }: { entry: PlayerChallenge; now: number; onRefresh: (() => void) | null }) {
  if (!entry.challenge.resetPeriod) return <span className={styles.timer}>No time limit</span>;
  if (!entry.resetsAt) return null;
  const left = formatCountdown(entry.resetsAt, now);
  return (
    <span className={styles.timer}>
      <Icon name="refresh" /> {left ? `Resets in ${left}` : onRefresh ? 'Reset is late' : 'Resetting…'}
      {!left && onRefresh && (
        <Button variant="plain" size="sm" onClick={onRefresh}>
          Refresh
        </Button>
      )}
    </span>
  );
}

function ActiveCard({
  entry,
  now,
  pending,
  flash,
  canClaim,
  onClaim,
  onRefresh,
}: {
  entry: PlayerChallenge;
  now: number;
  /** Set when the reset is late after the automatic retries. */
  onRefresh: (() => void) | null;
  pending: boolean;
  flash: boolean;
  /** `ChallengeBoard.canClaim`: false hides the claim button (the data layer sets it). */
  canClaim: boolean;
  onClaim: (entry: PlayerChallenge, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { challenge } = entry;
  const finished = isClaimable(entry);
  const claimable = finished && canClaim;
  const done = entry.rewardClaimed;
  return (
    <li className={cx(styles.card, claimable && styles.claimable, done && styles.done)}>
      <div className={styles.cardHead}>
        <Tag challenge={challenge} />
        <h3 className={styles.name}>{challenge.name}</h3>
        <Reward gold={challenge.rewardGold} />
      </div>
      <div className={styles.descRow}>
        <p className={styles.desc}>{challenge.description}</p>
        <Countdown entry={entry} now={now} onRefresh={onRefresh} />
      </div>
      <div className={styles.cardFoot}>
        <ProgressBar
          value={entry.progress}
          max={challenge.conditionValue}
          label={`${challenge.name} progress`}
          text={`${formatNumber(entry.progress)} / ${formatNumber(challenge.conditionValue)}`}
          tone={finished || done ? 'gold' : 'teal'}
          size="sm"
          className={styles.bar}
        />
        {done ? (
          <span className={styles.claimed}>
            <Icon name="check" /> Claimed
          </span>
        ) : finished && !canClaim ? (
          <span className={styles.claimed}>
            <Icon name="check" /> Finished
          </span>
        ) : (
          <Button
            variant="cta"
            tone={claimable ? 'teal' : 'violet'}
            size="sm"
            disabled={!claimable}
            loading={pending}
            icon={claimable ? <Icon name="sparkle" /> : undefined}
            onClick={(event) => onClaim(entry, event)}
            className={cx(claimable && styles.claimButton)}
            sound={false}
          >
            {claimable ? 'Claim reward' : 'In progress'}
          </Button>
        )}
      </div>
      {flash && (
        <span className={styles.flash} aria-hidden="true">
          +{formatNumber(challenge.rewardGold)}
        </span>
      )}
    </li>
  );
}

function AvailableCard({ challenge, pending, onAccept }: { challenge: Challenge; pending: boolean; onAccept: (c: Challenge) => void }) {
  return (
    <li className={cx(styles.card, styles.available)}>
      <div className={styles.cardHead}>
        <Tag challenge={challenge} />
        <h3 className={styles.name}>{challenge.name}</h3>
        <Reward gold={challenge.rewardGold} />
      </div>
      <p className={styles.desc}>{challenge.description}</p>
      <div className={styles.cardFoot}>
        <span className={styles.timer}>{challenge.resetPeriod ? `Resets ${challenge.resetPeriod === 'daily' ? 'a day' : 'a week'} after you accept` : 'No time limit'}</span>
        <Button variant="cta" tone="teal" size="sm" loading={pending} onClick={() => onAccept(challenge)}>
          Accept
        </Button>
      </div>
    </li>
  );
}

function BackRewards({ collection }: { collection: CardBackCollection }) {
  const backs = collection.backs.filter((b) => b.unlockType === 'challenge');
  if (backs.length === 0) return null;
  return (
    <Panel variant="plain" padding="md" className={styles.backs} aria-labelledby="back-rewards-title">
      <h2 id="back-rewards-title" className={styles.sideTitle}>
        Card back rewards
      </h2>
      <ul className={styles.backList}>
        {backs.map((b) => {
          const text = unlockText(b);
          return (
            <li key={b.id} className={styles.backItem}>
              <CardBackPreview slug={b.slug} width="max(52px, calc(96 * var(--u)))" locked={!b.owned} animated={b.owned} />
              <div className={styles.backText}>
                <span className={styles.backName}>{b.name}</span>
                <RarityChip rarity={b.rarity} />
                {b.owned ? (
                  <span className={styles.unlocked}>
                    <Icon name="check" /> Unlocked
                  </span>
                ) : (
                  <>
                    <span className={styles.backHow}>{b.description}</span>
                    {b.progress && (
                      <ProgressBar
                        size="sm"
                        tone="violet"
                        value={b.progress.current}
                        max={b.progress.target}
                        label={`${b.name}: ${text.progressLabel ?? 'progress'}`}
                        text={`${b.progress.current} / ${b.progress.target}`}
                      />
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function CardsSkeleton({ count }: { count: number }) {
  return (
    <ul className={styles.list} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={styles.card}>
          <Skeleton shape="text" width="45%" />
          <Skeleton shape="text" width="70%" />
          <Skeleton height="max(24px, calc(40 * var(--u)))" />
        </li>
      ))}
    </ul>
  );
}

/** Active first claimable, then in progress, then claimed; the board order otherwise. */
function activeOrder(entries: readonly PlayerChallenge[]): PlayerChallenge[] {
  const rank = (e: PlayerChallenge) => (isClaimable(e) ? 0 : e.rewardClaimed ? 2 : 1);
  return entries.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map(({ e }) => e);
}

/**
 * Challenges (PARITY 104): accepted challenges with progress, live reset timers and the claim
 * moment (coins fly into the gold counter, which counts up from the server's new balance), the
 * challenges to accept, and on the 2.0 backend the card backs that claims unlock.
 */
export default function ChallengesScreen() {
  useAudioScene('menu');
  const board = useChallengeBoard();
  const cardBacks = useMyCardBacks();
  const now = useNow(1000);
  const [pending, setPending] = useState<number | null>(null);
  const [flashId, setFlashId] = useState<number | null>(null);
  const [burst, setBurst] = useState<CoinBurstRequest | null>(null);
  const [unlocked, setUnlocked] = useState<CardBackRef[]>([]);
  const [announcement, setAnnouncement] = useState('');

  const collection = cardBacks.data;
  const features = cardBackFeatures(collection);
  const data = board.data;
  const canClaim = data?.canClaim === true;

  // A daily/weekly period ended: the server resets progress on the next read. If it has not yet
  // (slow reset job, client clock ahead), read again with backoff, then offer a manual refresh.
  const ended = data?.active.filter((e) => e.resetsAt !== null && Date.parse(e.resetsAt) <= now) ?? [];
  const endedKey = ended.length > 0 ? ended.map((e) => `${e.challenge.id}@${e.resetsAt}`).join(',') : null;
  const [retries, setRetries] = useState<{ key: string | null; count: number }>({ key: null, count: 0 });
  const retryCount = retries.key === endedKey ? retries.count : 0;
  const resetLate = endedKey !== null && retryCount >= RESET_RETRY_MS.length;
  const { reload } = board;
  useEffect(() => {
    if (endedKey === null || retryCount >= RESET_RETRY_MS.length) return;
    const id = window.setTimeout(() => {
      setRetries({ key: endedKey, count: retryCount + 1 });
      void reload();
    }, RESET_RETRY_MS[retryCount]);
    return () => window.clearTimeout(id);
  }, [endedKey, retryCount, reload]);
  const refresh = resetLate ? () => void reload() : null;

  const claim = async (entry: PlayerChallenge, event: MouseEvent<HTMLButtonElement>) => {
    if (pending !== null) return;
    const from = event.currentTarget.getBoundingClientRect();
    setPending(entry.challenge.id);
    try {
      const result = await getServices().challenges.claim(entry.challenge.id);
      // The visible gold counter (header, or under it on phones).
      const anchor = [...document.querySelectorAll('[data-gold-anchor]')].find((el) => el.getClientRects().length > 0);
      const to = anchor?.getBoundingClientRect() ?? null;
      setBurst((b) => ({ id: (b?.id ?? 0) + 1, from, to, coins: Math.round(result.gold / 30) }));
      setFlashId(entry.challenge.id);
      window.setTimeout(() => setFlashId((id) => (id === entry.challenge.id ? null : id)), 1600);
      playSound('meta.challenge');
      window.setTimeout(() => playSound('meta.gold'), 650);
      setAnnouncement(`${entry.challenge.name}: ${formatNumber(result.gold)} gold claimed.`);
      if (result.unlockedCardBacks.length > 0) setUnlocked(result.unlockedCardBacks);
      if (features.available) void cardBacks.reload();
    } catch (error) {
      toastError(error, `Could not claim ${entry.challenge.name}. Please try again.`);
    } finally {
      setPending(null);
    }
  };

  const accept = async (challenge: Challenge) => {
    if (pending !== null) return;
    setPending(challenge.id);
    try {
      await getServices().challenges.accept(challenge.id);
      setAnnouncement(`${challenge.name} accepted.`);
    } catch (error) {
      toastError(error, `Could not accept ${challenge.name}. Please try again.`);
    } finally {
      setPending(null);
    }
  };

  let active;
  let available;
  if (board.loading) {
    active = <CardsSkeleton count={3} />;
    available = <CardsSkeleton count={2} />;
  } else if (board.error && !data) {
    active = (
      <div className={styles.problem} role="alert">
        <p>{board.error.message}</p>
        <Button variant="cta" size="sm" icon={<Icon name="refresh" />} onClick={() => void board.reload()}>
          Try again
        </Button>
      </div>
    );
    available = null;
  } else {
    const activeList = activeOrder(data?.active ?? []);
    active =
      activeList.length === 0 ? (
        <EmptyState icon="scroll" title="No active challenges" message="Accept a challenge to start earning gold with every game." />
      ) : (
        <ul className={styles.list}>
          {activeList.map((entry) => (
            <ActiveCard key={entry.challenge.id} entry={entry} now={now} pending={pending === entry.challenge.id} flash={flashId === entry.challenge.id} canClaim={canClaim} onClaim={(e, ev) => void claim(e, ev)} onRefresh={refresh} />
          ))}
        </ul>
      );
    const availableList = data?.available ?? [];
    available =
      availableList.length === 0 ? (
        <EmptyState icon="check" title="All accepted" message="New challenges open up as the daily and weekly ones reset." />
      ) : (
        <ul className={styles.list}>
          {availableList.map((c) => (
            <AvailableCard key={c.id} challenge={c} pending={pending === c.id} onAccept={(ch) => void accept(ch)} />
          ))}
        </ul>
      );
  }

  const claimableCount = data?.active.filter(isClaimable).length ?? 0;

  return (
    <ScreenFrame title="Challenges" onBack={() => back('menu.home')} actions={<HeaderGold />} width="wide">
      <PhoneGold />
      <div className={styles.layout}>
        <Panel variant="ornate" padding="lg" className={styles.main} aria-labelledby="active-title" aria-busy={board.fetching || undefined}>
          <header className={styles.head}>
            <h2 id="active-title" className={styles.title}>
              Your challenges
            </h2>
            {claimableCount > 0 && canClaim && (
              <span className={styles.ready}>
                <Icon name="sparkle" /> {claimableCount === 1 ? '1 reward ready' : `${claimableCount} rewards ready`}
              </span>
            )}
          </header>
          {active}
        </Panel>

        <div className={styles.side}>
          <Panel variant="ornate" padding="lg" aria-labelledby="available-title">
            <h2 id="available-title" className={styles.title}>
              Available
            </h2>
            {available}
          </Panel>
          {features.available && collection && <BackRewards collection={collection} />}
        </div>
      </div>
      <CoinBurst burst={burst} />
      {unlocked.length > 0 && <UnlockDialog backs={unlocked} title="Card back unlocked!" canEquip={features.canEquip} onClose={() => setUnlocked([])} />}
      <p className="v2-visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </ScreenFrame>
  );
}
