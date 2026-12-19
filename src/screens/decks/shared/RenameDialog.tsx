import { useRef, useState, type FormEvent } from 'react';
import { isDataError } from '../../../data/errors';
import { DECK_ISSUE_MESSAGES, DECK_NAME_MAX, deckNameProblem } from '../../../data/rules';
import type { Deck } from '../../../data/types';
import { Button } from '../../../ui/components/Button';
import { Modal } from '../../../ui/components/Modal';
import { TextField } from '../../../ui/components/TextField';
import styles from './RenameDialog.module.css';

export interface RenameDialogProps {
  deck: Deck | null;
  busy?: boolean;
  onCancel: () => void;
  /** Resolves when saved; a `validation` DataError is shown in the field. */
  onSubmit: (name: string) => Promise<void>;
}

/** Rename a deck (deck-name rule mirrored from the server: 1–40 characters, trimmed). */
export function RenameDialog(props: RenameDialogProps) {
  return props.deck ? <RenameDialogOpen key={props.deck.id} {...props} deck={props.deck} /> : null;
}

function RenameDialogOpen({ deck, busy = false, onCancel, onSubmit }: RenameDialogProps & { deck: Deck }) {
  const [name, setName] = useState(deck.name);
  const [error, setError] = useState<string | null>(null);
  // A legacy name that breaks the rule says so at once (review M1).
  const [touched, setTouched] = useState(() => deckNameProblem(deck.name) !== null);
  const input = useRef<HTMLInputElement>(null);

  const problem = deckNameProblem(name) ? DECK_ISSUE_MESSAGES.deck_name_invalid : null;
  const shown = error ?? (touched ? problem : null);
  const unchanged = name.trim() === deck.name.trim();

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    setTouched(true);
    if (problem || busy) return;
    if (unchanged) {
      onCancel();
      return;
    }
    try {
      await onSubmit(name.trim());
    } catch (err) {
      setError(isDataError(err) ? err.message : 'The deck could not be renamed.');
    }
  };

  return (
    <Modal
      open
      onClose={onCancel}
      title="Rename deck"
      size="sm"
      dismissible={!busy}
      initialFocusRef={input}
      actions={
        <>
          <Button variant="cta" tone="violet" size="sm" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant="cta" size="sm" onClick={() => void submit()} loading={busy}>
            Save name
          </Button>
        </>
      }
    >
      <form className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          ref={input}
          label="Deck name"
          value={name}
          maxLength={DECK_NAME_MAX + 10}
          autoComplete="off"
          spellCheck={false}
          error={shown ?? undefined}
          hint={`${[...name.trim()].length}/${DECK_NAME_MAX} characters`}
          onChange={(e) => {
            setName(e.currentTarget.value);
            setError(null);
          }}
          onBlur={() => setTouched(true)}
        />
      </form>
    </Modal>
  );
}
