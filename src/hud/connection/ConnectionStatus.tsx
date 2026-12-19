import { useEffect, useRef, useState } from 'react';
import { useMatchState } from '../../match/react/matchContext';
import { Button, Icon, Panel } from '../../ui';
import { useAnchored, useHud } from '../hudContext';
import { PLATE_OFFSET } from '../plates/layout';
import { CONNECTION_TEXT, NET_TEXT } from '../text';
import styles from './ConnectionStatus.module.css';

/** How long "X is back" stays. */
export const OPPONENT_BACK_MS = 2500;

/**
 * Own connection: while the session restores the socket the shell shows its "Reconnecting…"
 * banner and the table stays as it is (PARITY 81). Only when this game cannot be restored
 * (the session gave up, or the game is gone) does the HUD say so and offer the menu (PARITY 82).
 * When the server says the game ended meanwhile, the scrim says that, not a failed connection.
 */
function OwnConnection() {
  const { actions } = useHud();
  const connection = useMatchState((s) => s.connection);
  const over = useMatchState((s) => s.presented.result !== null);
  // Latched: later notices may push the server's line out of the store (it keeps the last few).
  const goneNotice = useMatchState((s) => s.notices.some((n) => n.text === NET_TEXT.gameGone));
  const [gone, setGone] = useState(false);
  if (goneNotice && !gone) setGone(true);
  if ((connection !== 'lost' && connection !== 'reconnectFailed') || over) return null;
  return (
    <div className={styles.scrim} data-hud-capture>
      <Panel variant="plain" padding="md" className={styles.card} role="alert">
        <Icon name="alert" size="1.6em" tone="gold" />
        <div className={styles.copy}>
          <p className={styles.title}>{gone ? CONNECTION_TEXT.gameGone : CONNECTION_TEXT.failed}</p>
          <p className={styles.hint}>{gone ? CONNECTION_TEXT.gameGoneHint : CONNECTION_TEXT.failedHint}</p>
        </div>
        <Button variant="cta" size="sm" autoFocus onClick={actions.leave}>
          Back to menu
        </Button>
      </Panel>
    </div>
  );
}

function formatSeconds(ms: number): string {
  return `${Math.max(0, Math.ceil(ms / 1000))} s`;
}

/** Opponent left: live countdown of their reconnect window (PARITY 83, fix B12). */
function OpponentConnection() {
  const state = useMatchState((s) => s.opponentConnection);
  const name = useMatchState((s) => s.presented.players.opponent.username);
  const over = useMatchState((s) => s.presented.result !== null);
  const countdown = useRef<HTMLSpanElement>(null);
  const [backAt, setBackAt] = useState<number | null>(null);
  // Under the opponent's name plate: the news sits where the player looks for the opponent.
  const anchor = useAnchored<HTMLDivElement>({ key: 'hero:opponent', lift: 0.3, dx: PLATE_OFFSET.opponent.dx, dy: PLATE_OFFSET.opponent.dy + 76 });

  const disconnected = state?.status === 'disconnected' && !over;
  const at = state?.at;
  const secondsLeft = state?.secondsLeft ?? 30;

  useEffect(() => {
    if (!disconnected) return;
    const deadline = Date.now() + secondsLeft * 1000;
    const paint = () => {
      if (countdown.current) countdown.current.textContent = formatSeconds(deadline - Date.now());
    };
    paint();
    const timer = setInterval(paint, 250);
    return () => clearInterval(timer);
  }, [disconnected, at, secondsLeft]);

  useEffect(() => {
    if (state?.status !== 'reconnected') return;
    const shown = setTimeout(() => setBackAt(state.at), 0);
    const hide = setTimeout(() => setBackAt(null), OPPONENT_BACK_MS);
    return () => {
      clearTimeout(shown);
      clearTimeout(hide);
    };
  }, [state?.status, state?.at]);

  let content = null;
  if (disconnected) {
    content = (
      <Panel variant="plain" padding="sm" className={styles.banner} role="status" data-testid="opponent-disconnected">
        <Icon name="alert" size="1.2em" tone="gold" />
        <span className={styles.bannerText}>
          <strong>{CONNECTION_TEXT.opponentDisconnected(name)}</strong> {CONNECTION_TEXT.opponentWaiting}
        </span>
        {/* Filled by the interval above (no React render per tick). */}
        <span ref={countdown} className={styles.countdown} data-testid="opponent-countdown" />
      </Panel>
    );
  } else if (backAt !== null && !over) {
    content = (
      <Panel variant="plain" padding="sm" className={styles.banner} role="status">
        <Icon name="success" size="1.2em" tone="teal" />
        <span className={styles.bannerText}>{CONNECTION_TEXT.opponentReconnected(name)}</span>
      </Panel>
    );
  }
  return (
    <div ref={anchor} className={styles.anchor}>
      {content}
    </div>
  );
}

/** In-match connection states (the shell shows session-wide problems such as "opened elsewhere"). */
export function ConnectionStatus() {
  return (
    <>
      <OpponentConnection />
      <OwnConnection />
    </>
  );
}
