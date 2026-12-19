import { useEffect, useState } from 'react';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { Modal } from '../../ui/components/Modal';
import { go, ROUTES } from '../menu/nav';
import { useSessionStatus, type PlaySession } from './gameSession';
import styles from './Session.module.css';

/**
 * "Your game is still running": shown on menu screens while the session holds an unfinished
 * game (after a page reload, a closed match screen or a reconnect). On mount it asks the
 * server once (`attemptReconnect`), so a game that survived a reload is found at once.
 * `suppressed` hides it while the screen itself is handing a new game to the match screen.
 */
export function RunningGamePrompt({ session, suppressed = false }: { session: PlaySession | null; suppressed?: boolean }) {
  const status = useSessionStatus(session);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const connected = status.connection === 'connected';

  useEffect(() => {
    if (!session || !connected) return;
    session.attemptReconnect().catch(() => undefined);
  }, [session, connected]);

  const activity = status.activity;
  const running = activity.kind === 'inGame' && !activity.over ? activity.gameId : null;
  const open = running !== null && !suppressed && dismissed !== running && !confirming;

  return (
    <>
      <Modal
        open={open}
        size="sm"
        title="Game in progress"
        onClose={() => setDismissed(running)}
        actions={
          <>
            <Button variant="cta" tone="ruby" size="sm" onClick={() => setConfirming(true)}>
              Surrender
            </Button>
            <Button variant="cta" tone="teal" size="sm" onClick={() => go(ROUTES.match)}>
              Return to game
            </Button>
          </>
        }
      >
        <p className={styles.modalText}>
          {activity.kind === 'inGame' && activity.isAIGame ? 'Your game against the AI is still running.' : 'Your online game is still running.'} Return to it now — if you stay away, your opponent may win by default.
        </p>
      </Modal>
      <ConfirmDialog
        open={confirming && running !== null}
        title="Surrender the game?"
        message="The game ends at once and counts as a loss."
        confirmLabel="Surrender"
        danger
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          session?.surrender();
          setConfirming(false);
          setDismissed(running);
        }}
      />
    </>
  );
}
