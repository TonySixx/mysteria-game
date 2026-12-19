import { useMyDecks } from '../../data/react/hooks';
import { Button } from '../../ui/components/Button';
import { Modal } from '../../ui/components/Modal';
import { go, ROUTES } from './nav';
import type { RegistrationNote } from './welcome';
import styles from './Home.module.css';

export interface WelcomeDialogProps {
  open: boolean;
  username: string;
  /** From the register screen of this tab, when the account was just created. */
  note: RegistrationNote | null;
  /** Remember that the player has seen it (tutorial key) and close. */
  onDone: () => void;
}

/**
 * First visit of a player on this device (PARITY 6, owner request: starter deck): a short
 * welcome that points to the tutorial and a practice game against the AI. Closing it in any
 * way marks the introduction as seen; the tutorial stays reachable from the menu.
 */
export function WelcomeDialog({ open, username, note, onDone }: WelcomeDialogProps) {
  const decks = useMyDecks(open);
  const active = decks.data?.find((d) => d.isActive) ?? null;

  return (
    <Modal
      open={open}
      onClose={onDone}
      title="Welcome to Mysteria"
      size="md"
      actions={
        <>
          <Button
            variant="cta"
            tone="violet"
            size="sm"
            onClick={() => {
              onDone();
              go(ROUTES.playAI);
            }}
          >
            Play vs AI
          </Button>
          <Button
            variant="cta"
            tone="teal"
            size="sm"
            onClick={() => {
              onDone();
              go(ROUTES.tutorial);
            }}
          >
            How to play
          </Button>
        </>
      }
    >
      <div className={styles.welcome}>
        <p className={styles.welcomeLead}>
          Greetings, <span className={styles.name}>{username}</span>!
        </p>
        {note?.usernameAdjusted && (
          <p className={styles.welcomeNote}>
            The name “{note.requested}” was taken in the meantime, so your account is called <span className={styles.name}>{username}</span>.
          </p>
        )}
        <p>
          {active
            ? `Your ${active.name} is ready: 30 cards, already chosen for battle. Build your own decks later in the Deck Builder.`
            : 'Build a deck of 30 cards in the Deck Builder, then pick your first opponent.'}
        </p>
        <p>New here? “How to play” shows the basics in a minute. Or jump straight into a practice duel against the AI.</p>
      </div>
    </Modal>
  );
}
