import { useState } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { Button } from '../../ui/components/Button';
import { Icon, type IconName } from '../../ui/components/Icon';
import { Panel } from '../../ui/components/Panel';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { Spinner } from '../../ui/components/Spinner';
import { cx } from '../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import coinUrl from '../../ui/art/coin.webp';
import { go, ROUTES } from '../menu/nav';
import { ActiveDeck } from './ActiveDeck';
import { ConnectionStatus } from './ConnectionStatus';
import { useGameSession, useSessionStatus } from './gameSession';
import { usePlayReadiness, type Blocker } from './readiness';
import { AI_WIN_GOLD } from './rewards';
import { RunningGamePrompt } from './RunningGamePrompt';
import type { AIDifficulty } from './sessionTypes';
import { StartNotice } from './StartNotice';
import { formatElapsed, nowMs, useElapsed } from './useElapsed';
import { useStartFlow } from './useStartFlow';
import styles from './Play.module.css';

interface Opponent {
  id: AIDifficulty;
  name: string;
  /** A persona for the card (decorative; the server picks hero and deck). */
  persona: string;
  text: string;
  icon: IconName;
  /** 1–3 marks, so the level never depends on colour alone. */
  level: 1 | 2 | 3;
}

/** PARITY §4.12 texts. */
const OPPONENTS: readonly Opponent[] = [
  { id: 'easy', name: 'Easy', persona: 'The Apprentice', icon: 'heart', level: 1, text: 'A simple deck and a forgiving opponent. Good for learning or trying out a new deck.' },
  { id: 'medium', name: 'Medium', persona: 'The Duelist', icon: 'sword', level: 2, text: 'A strong deck in steady hands. Careless turns will cost you.' },
  { id: 'hard', name: 'Hard', persona: 'The Archmage', icon: 'crown', level: 3, text: 'A strong deck and a player who thinks ahead and expects your best answer.' },
];

function BlockerNotice({ blocker, onRetryDecks }: { blocker: Blocker; onRetryDecks: () => void }) {
  if (blocker.kind === 'loading' || blocker.kind === 'connecting') return null;
  const deckProblem = blocker.kind === 'noDeck' || blocker.kind === 'incompleteDeck';
  return (
    <div className={cx(styles.notice, deckProblem ? styles.warning : styles.error)} role="alert">
      <Icon name="alert" className={styles.noticeIcon} />
      <span className={styles.noticeText}>{blocker.message}</span>
      {deckProblem && (
        <Button variant="cta" tone="violet" size="sm" onClick={() => go(ROUTES.decks)}>
          Open the Deck Builder
        </Button>
      )}
      {blocker.kind === 'decksFailed' && (
        <Button variant="plain" size="sm" onClick={onRetryDecks}>
          Retry
        </Button>
      )}
    </div>
  );
}

/**
 * `/play/ai` (`play.ai`): three opponents to choose from (PARITY 18), the deck and hero the
 * player brings, and a clear refusal with a way forward without a complete active deck.
 * Choosing an opponent starts the game at once; the VS moment then opens the match.
 */
export default function PlayAIScreen() {
  useAudioScene('menu');
  const session = useGameSession();
  const status = useSessionStatus(session);
  const ready = usePlayReadiness(session !== null, status);
  const flow = useStartFlow(session, 'ai');
  const [pending, setPending] = useState<{ difficulty: AIDifficulty; since: number } | null>(null);
  const elapsed = useElapsed(pending?.since ?? null);

  const start = (difficulty: AIDifficulty) => {
    if (!session || pending || ready.blocker || session.status$.get().activity.kind === 'searching') return;
    playUiSound(UI_SOUNDS.confirm);
    setPending({ difficulty, since: nowMs() });
    void flow
      .run(
        () => session.startAIGame(difficulty),
        () => start(difficulty),
      )
      .finally(() => setPending(null));
  };

  // The server refuses an AI start while this account searches for a PvP game: cancel it first.
  const searching = status.activity.kind === 'searching';
  const disabled = ready.blocker !== null || searching || pending !== null || flow.started !== null;

  return (
    // PARITY 18: no way out while the game is being started (the start cannot be cancelled).
    <ScreenFrame title="Play vs AI" onBack={pending || flow.started ? undefined : () => back(ROUTES.home)} width="wide">
      <ConnectionStatus session={session} />
      <div className={styles.aiLayout}>
        <header className={styles.intro}>
          <h2 className={styles.heading}>Choose your opponent</h2>
          <p className={styles.sub}>Their hero and deck are a surprise. The rules are the same for both of you.</p>
        </header>

        <Panel variant="plain" padding="sm" className={styles.deckPanel}>
          <ActiveDeck deck={ready.deck} hero={ready.hero} loading={ready.decksLoading} />
        </Panel>

        {ready.blocker && <BlockerNotice blocker={ready.blocker} onRetryDecks={ready.reloadDecks} />}
        {searching && (
          <StartNotice
            notice={{ message: 'You are searching for an online opponent. Cancel that search to play against the AI.', action: 'cancelSearch', actionLabel: 'Cancel search', tone: 'warning' }}
            onAction={flow.act}
          />
        )}
        {flow.notice && <StartNotice notice={flow.notice} onAction={flow.act} />}

        <ul className={styles.opponents} aria-label="Opponents">
          {OPPONENTS.map((o) => {
            const busy = pending?.difficulty === o.id;
            return (
              <li key={o.id}>
                <button
                  type="button"
                  className={cx(styles.opponent, styles[o.id], busy && styles.busy)}
                  disabled={disabled}
                  aria-describedby={`ai-${o.id}-text`}
                  aria-busy={busy || undefined}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && !disabled && playUiSound(UI_SOUNDS.hover)}
                  onClick={() => start(o.id)}
                >
                  <span className={styles.oppEmblem} aria-hidden="true">
                    <Icon name={o.icon} tone="gold" />
                  </span>
                  <span className={styles.oppPersona}>{o.persona}</span>
                  <span className={styles.oppName}>{o.name}</span>
                  <span className={styles.oppLevel} aria-label={`Difficulty ${o.level} of 3`} role="img">
                    {[1, 2, 3].map((n) => (
                      <span key={n} className={cx(styles.pip, n <= o.level && styles.pipOn)} />
                    ))}
                  </span>
                  <span id={`ai-${o.id}-text`} className={styles.oppText}>
                    {o.text}
                  </span>
                  <span className={styles.oppReward}>
                    <img src={coinUrl} alt="" draggable={false} /> Win: {AI_WIN_GOLD[o.id]} gold
                  </span>
                  <span className={styles.oppAction}>
                    {busy ? (
                      <>
                        <Spinner size="sm" label={null} /> Finding your opponent… {formatElapsed(elapsed)}
                      </>
                    ) : (
                      'Play'
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {ready.blocker?.kind === 'connecting' && (
          <p className={styles.waiting} role="status">
            <Spinner size="sm" label={null} /> {ready.blocker.message}
          </p>
        )}
      </div>
      <RunningGamePrompt session={session} suppressed={pending !== null || flow.started !== null} />
      {flow.overlays}
    </ScreenFrame>
  );
}
