import { useEffect, useState } from 'react';
import { Button, GoldCounter, Icon, ProgressBar, RarityChip, Spinner } from '../../ui';
import type { Rarity } from '../../ui';
import { useHud } from '../hudContext';
import { notCountedText, REWARDS_TEXT } from '../text';
import { signed, type HudRewards } from './rewards';
import styles from './RewardsPanel.module.css';

/** Rewards normally arrive within a second of the result; after this we stop waiting visibly. */
export const REWARDS_SLOW_MS = 10_000;

const RARITIES: readonly string[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

function Waiting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), REWARDS_SLOW_MS);
    return () => clearTimeout(timer);
  }, []);
  return slow ? (
    <p className={styles.note}>{REWARDS_TEXT.slow}</p>
  ) : (
    <div className={styles.waiting} role="status">
      <Spinner size="sm" label={null} />
      <span>{REWARDS_TEXT.waiting}</span>
    </div>
  );
}

export interface RewardsPanelProps {
  rewards: HudRewards | null;
  onOpenChallenges?: () => void;
}

/**
 * What the game earned (PARITY 89, protocol v2 `rewardEarned`): gold, rank change, completed
 * challenges ("claim in Challenges"), challenge progress, unlocked card backs, or why the game
 * did not count; "will be recorded shortly" until a late (`delayed`) update arrives.
 */
export function RewardsPanel({ rewards, onOpenChallenges }: RewardsPanelProps) {
  const aiGame = useHud().info.isAIGame === true;
  if (!rewards) return <Waiting />;
  const nothing = rewards.gold === 0 && !rewards.rank && rewards.completedChallenges.length === 0 && rewards.challengeProgress.length === 0 && rewards.unlockedCardBacks.length === 0;

  return (
    <section className={styles.panel} aria-label="Rewards" data-testid="rewards">
      {!rewards.recorded && (
        <p className={styles.note} role="status">
          {REWARDS_TEXT.notRecorded}
        </p>
      )}
      {rewards.delayed && <p className={styles.note}>{REWARDS_TEXT.delayed}</p>}
      {!rewards.counts && (
        <p className={styles.blocked} role="note">
          <Icon name="info" size="1.1em" />
          <span>{notCountedText(rewards.blockedReason, aiGame)}</span>
        </p>
      )}

      {(rewards.gold > 0 || rewards.rank) && (
        <div className={styles.headline}>
          {rewards.gold > 0 && (
            <div className={styles.stat}>
              <span className={styles.label}>Gold</span>
              <span className={styles.gold}>
                <span className={styles.plus}>+</span>
                <GoldCounter amount={rewards.gold} size="md" />
              </span>
            </div>
          )}
          {rewards.rank && (
            <div className={styles.stat}>
              <span className={styles.label}>Rank</span>
              <span className={styles.rank}>
                <span className={styles.rankValue}>{rewards.rank.after}</span>
                <span className={rewards.rank.delta >= 0 ? styles.up : styles.down}>{signed(rewards.rank.delta)}</span>
              </span>
            </div>
          )}
        </div>
      )}

      {rewards.completedChallenges.length > 0 && (
        <div className={styles.group}>
          <h3 className={styles.heading}>Challenges completed</h3>
          <ul className={styles.list}>
            {rewards.completedChallenges.map((c, i) => (
              <li key={`${c.name}-${i}`} className={styles.challenge}>
                <Icon name="trophy" size="1.1em" tone="gold" />
                <span className={styles.challengeName}>{c.name}</span>
                {c.rewardGold > 0 && <span className={styles.reward}>+{c.rewardGold} gold</span>}
              </li>
            ))}
          </ul>
          {onOpenChallenges ? (
            <Button variant="plain" size="sm" onClick={onOpenChallenges}>
              {REWARDS_TEXT.claimInChallenges}
            </Button>
          ) : (
            <p className={styles.note}>{REWARDS_TEXT.claimInChallenges}</p>
          )}
        </div>
      )}

      {rewards.challengeProgress.length > 0 && (
        <div className={styles.group}>
          <h3 className={styles.heading}>Challenge progress</h3>
          <ul className={styles.list}>
            {rewards.challengeProgress.map((c, i) => (
              <li key={`${c.name}-${i}`} className={styles.progress}>
                <ProgressBar size="sm" tone="gold" value={Math.min(c.progress, c.target)} max={c.target} label={c.name} text={`${Math.min(c.progress, c.target)} / ${c.target}`} />
                <span className={styles.progressName}>{c.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rewards.unlockedCardBacks.length > 0 && (
        <div className={styles.group}>
          <h3 className={styles.heading}>New card back</h3>
          <ul className={styles.list}>
            {rewards.unlockedCardBacks.map((b) => (
              <li key={b.id} className={styles.challenge}>
                <Icon name="sparkle" size="1.1em" tone="gold" />
                <span className={styles.challengeName}>{b.name}</span>
                {b.rarity && RARITIES.includes(b.rarity) && <RarityChip rarity={b.rarity as Rarity} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      {nothing && rewards.counts && rewards.recorded && <p className={styles.note}>{rewards.message ?? 'No rewards this time.'}</p>}
    </section>
  );
}
