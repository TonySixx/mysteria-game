import { useEffect, useMemo, useRef, useState } from 'react';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { Button, cx, Panel } from '../../ui';
import { useHud } from '../hudContext';
import { finalBlowText, OUTCOME_TITLE, outcomeOf, plainName, resultReasonText } from '../text';
import { readRewards } from './rewards';
import { RewardsPanel } from './RewardsPanel';
import styles from './GameOver.module.css';

/** The banner plays alone this long before the details (rewards, buttons) join it. */
export const DETAILS_AFTER_MS = 1600;

/**
 * Game over (PARITY 80, 84, 85, 86, 89): VICTORY / DEFEAT / DRAW across the table with the
 * reason and what dealt the final blow, then the rewards, the opponent's last chat line and the
 * ways out (play again, back to the menu). Driven by the PRESENTED result, so it appears when
 * the board has finished showing the end — and also when the player rejoins a finished game.
 */
export function GameOver() {
  const controller = useMatch();
  const { actions } = useHud();
  const result = useMatchState((s) => s.presented.result);
  const finalBlow = useMatchState((s) => s.finalBlow);
  const selfName = useMatchState((s) => s.presented.players.self.username);
  const opponentName = useMatchState((s) => plainName(s.presented.players.opponent.username, s.presented.isAIGame));
  const rawRewards = useMatchState((s) => s.rewards);
  const chat = useMatchState((s) => s.chat);
  const [details, setDetails] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);

  const rewards = useMemo(() => readRewards(rawRewards), [rawRewards]);
  const lastOpponentLine = useMemo(() => [...chat].reverse().find((line) => !line.own) ?? null, [chat]);
  const shown = result !== null;

  useEffect(() => {
    if (!shown) return;
    controller.setInspect(null);
    const timer = setTimeout(() => setDetails(true), DETAILS_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setDetails(false);
    };
  }, [shown, controller]);

  useEffect(() => {
    if (details) primary.current?.focus({ preventScroll: true });
  }, [details]);

  if (!result) return null;
  const outcome = outcomeOf(result);
  const names = { self: selfName, opponent: opponentName };
  const blow = result.reason === 'heroDefeated' ? finalBlowText(finalBlow, names) : null;

  const leave = () => {
    setLeaving(true);
    actions.leave();
  };

  return (
    <div
      className={cx(styles.layer, styles[outcome], details && styles.withDetails)}
      data-hud-capture
      data-testid="game-over"
      role="dialog"
      aria-modal="false"
      aria-labelledby="hud-game-over-title"
      onClick={() => setDetails(true)}
    >
      <div className={styles.banner}>
        <p className={styles.kicker} aria-hidden="true">
          Game over
        </p>
        <h2 id="hud-game-over-title" className={styles.title}>
          {OUTCOME_TITLE[outcome]}
        </h2>
        <p className={styles.reason}>{resultReasonText(result, names)}</p>
        {blow && <p className={styles.blow}>{blow}</p>}
      </div>

      {details && (
        <Panel variant="plain" padding="md" className={styles.details} onClick={(e) => e.stopPropagation()}>
          {lastOpponentLine && (
            <figure className={styles.chat}>
              <blockquote className={styles.quote}>{lastOpponentLine.text}</blockquote>
              <figcaption className={styles.sender}>{lastOpponentLine.sender}</figcaption>
            </figure>
          )}
          <RewardsPanel rewards={rewards} onOpenChallenges={actions.openChallenges} />
          <div className={styles.actions}>
            {actions.playAgain && (
              <Button variant="cta" tone="violet" size="sm" onClick={actions.playAgain} disabled={leaving}>
                Play again
              </Button>
            )}
            <Button ref={primary} variant="cta" size="sm" onClick={leave} loading={leaving}>
              Back to menu
            </Button>
          </div>
        </Panel>
      )}
    </div>
  );
}
