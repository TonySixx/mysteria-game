import { useEffect, useRef, useState } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { getHeroPortraitUrl } from '../../lib/cardAssets';
import { AvatarBadge } from '../../ui/components/AvatarBadge';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { Panel } from '../../ui/components/Panel';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { Spinner } from '../../ui/components/Spinner';
import { cx } from '../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { go, ROUTES } from '../menu/nav';
import { ActiveDeck } from './ActiveDeck';
import { ConnectionStatus } from './ConnectionStatus';
import { useGameSession, useOnlinePlayers, useSessionStatus } from './gameSession';
import { OnlinePlayers } from './OnlinePlayers';
import { usePlayReadiness } from './readiness';
import { PVP_RANK_CHANGE, PVP_WIN_GOLD } from './rewards';
import { RunningGamePrompt } from './RunningGamePrompt';
import { StartNotice } from './StartNotice';
import { formatElapsed, useElapsed } from './useElapsed';
import { useStartFlow } from './useStartFlow';
import styles from './Play.module.css';

/** After this long without an opponent the screen suggests a game against the AI. */
const LONG_WAIT_S = 60;

/**
 * `/play/online` (`play.online`): find an opponent (any two searching players meet, PARITY 14),
 * with the elapsed time and Cancel; the VS moment when one is found; every refusal with its way
 * forward; who is online (PARITY 15); a running game is offered on entry (reconnect).
 */
export default function PlayOnlineScreen() {
  useAudioScene('menu');
  const session = useGameSession();
  const status = useSessionStatus(session);
  const players = useOnlinePlayers(session);
  const ready = usePlayReadiness(session !== null, status);
  const flow = useStartFlow(session, 'online');
  const searching = status.activity.kind === 'searching';
  const since = status.activity.kind === 'searching' ? status.activity.since : null;
  const elapsed = useElapsed(since);
  const [requested, setRequested] = useState(false);
  const searchingRef = useRef(false);
  const connected = session !== null && status.connection === 'connected';

  useEffect(() => {
    searchingRef.current = searching;
  }, [searching]);

  // Leaving the screen ends the search: a match found meanwhile would have nowhere to open.
  useEffect(
    () => () => {
      if (searchingRef.current) session?.cancelSearch();
    },
    [session],
  );

  const find = () => {
    if (!session || ready.blocker || searching || requested) return;
    playUiSound(UI_SOUNDS.confirm);
    setRequested(true);
    void flow.run(() => session.findGame(), find).finally(() => setRequested(false));
  };

  const cancel = () => {
    playUiSound(UI_SOUNDS.click);
    session?.cancelSearch();
  };

  const blocker = ready.blocker;
  const deckProblem = blocker?.kind === 'noDeck' || blocker?.kind === 'incompleteDeck';

  return (
    <ScreenFrame title="Play Online" onBack={() => back(ROUTES.home)} width="wide" layout="fill">
      <ConnectionStatus session={session} />
      <div className={styles.onlineLayout}>
        <Panel variant="ornate" padding="lg" className={styles.findPanel} aria-labelledby="find-title">
          <h2 id="find-title" className="v2-visually-hidden">
            Find an opponent
          </h2>
          <ActiveDeck deck={ready.deck} hero={ready.hero} loading={ready.decksLoading} />

          {searching ? (
            <div className={styles.search}>
              <span className={styles.searchRing} aria-hidden="true">
                <Icon name="search" tone="gold" />
              </span>
              <p className={styles.searchTitle} role="status">
                Searching for an opponent…
              </p>
              {/* Ticks every second: visible only, not announced. */}
              <p className={styles.searchTime} aria-hidden="true">
                {formatElapsed(elapsed)}
              </p>
              {elapsed >= LONG_WAIT_S && (
                <p className={styles.searchHint} role="status">
                  Few players are looking for a game right now. Keep waiting, or cancel and practise against the AI meanwhile.
                </p>
              )}
              <Button variant="cta" tone="ruby" size="md" onClick={cancel}>
                Cancel search
              </Button>
            </div>
          ) : (
            <div className={styles.findBox}>
              <div className={styles.duel} aria-hidden="true">
                <AvatarBadge imageUrl={ready.hero ? getHeroPortraitUrl(ready.hero.image, 512) : undefined} name={ready.hero?.name ?? 'Your hero'} level={null} size="lg" />
                <span className={styles.duelVs}>VS</span>
                <span className={styles.duelMystery}>?</span>
              </div>
              <p className={styles.findText}>
                Meet another player in a duel. A win pays {PVP_WIN_GOLD} gold and moves your rank +{PVP_RANK_CHANGE}; a loss costs {PVP_RANK_CHANGE} rank.
              </p>
              {blocker && blocker.kind !== 'loading' && (
                <div className={cx(styles.notice, deckProblem || blocker.kind === 'connecting' ? styles.warning : styles.error)} role={blocker.kind === 'connecting' ? 'status' : 'alert'}>
                  {blocker.kind === 'connecting' ? <Spinner size="sm" label={null} /> : <Icon name="alert" className={styles.noticeIcon} />}
                  <span className={styles.noticeText}>{blocker.message}</span>
                  {deckProblem && (
                    <Button variant="cta" tone="violet" size="sm" onClick={() => go(ROUTES.decks)}>
                      Open the Deck Builder
                    </Button>
                  )}
                  {blocker.kind === 'decksFailed' && (
                    <Button variant="plain" size="sm" onClick={ready.reloadDecks}>
                      Retry
                    </Button>
                  )}
                </div>
              )}
              {flow.notice && <StartNotice notice={flow.notice} onAction={flow.act} />}
              <Button variant="cta" tone="teal" size="lg" fullWidth loading={requested && !searching} disabled={blocker !== null || flow.started !== null} onClick={find} sound={false}>
                Find Game
              </Button>
            </div>
          )}
        </Panel>

        <Panel variant="plain" padding="md" className={styles.playersPanel}>
          <OnlinePlayers players={players} connected={connected} onRefresh={session ? () => session.refreshOnlinePlayers() : undefined} />
        </Panel>
      </div>
      <RunningGamePrompt session={session} suppressed={searching || requested || flow.started !== null} />
      {flow.overlays}
    </ScreenFrame>
  );
}
