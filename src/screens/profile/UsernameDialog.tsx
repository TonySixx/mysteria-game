import { useEffect, useId, useState, type FormEvent } from 'react';
import { getServices, isDataError, USERNAME_MAX, USERNAME_MIN, USERNAME_PROBLEM_MESSAGES, usernameProblem, userMessage, type UsernameProblem } from '../../data';
import { Button, Icon, Modal, TextField, toast } from '../../ui';
import styles from './UsernameDialog.module.css';

export interface UsernameDialogProps {
  open: boolean;
  current: string;
  onClose: () => void;
}

type Availability = { name: string; state: 'checking' | 'free' | 'problem'; problem?: UsernameProblem } | null;

const CHECK_DELAY_MS = 400;

/** Why the server refused a rename, in words. */
function refusal(error: unknown): string {
  if (isDataError(error, 'usernameTaken')) return USERNAME_PROBLEM_MESSAGES.taken;
  if (isDataError(error, 'validation')) {
    const problem = error.details.problem as UsernameProblem | undefined;
    if (problem && problem in USERNAME_PROBLEM_MESSAGES) return USERNAME_PROBLEM_MESSAGES[problem];
  }
  return userMessage(error);
}

/**
 * Rename (2.0 `set_my_username`): the rules of `data/rules` are checked while typing, the server's
 * `check_username` tells whether the name is free, and the server has the last word on save.
 */
export function UsernameDialog({ open, current, onClose }: UsernameDialogProps) {
  const formId = useId();
  const [value, setValue] = useState(current);
  const [availability, setAvailability] = useState<Availability>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const name = value.trim();
  const unchanged = name === current;
  const localProblem = unchanged ? null : usernameProblem(name);

  // Ask the server once the name follows the rules and typing paused.
  useEffect(() => {
    if (!open || unchanged || localProblem) return;
    let cancelled = false;
    const id = window.setTimeout(() => {
      setAvailability({ name, state: 'checking' });
      getServices()
        .auth.checkUsername(name)
        .then((check) => {
          if (cancelled) return;
          const ok = check.available || check.problem === null;
          setAvailability({ name, state: ok ? 'free' : 'problem', problem: check.problem ?? 'taken' });
        })
        .catch(() => {
          // The check is a courtesy; the save answers authoritatively.
          if (!cancelled) setAvailability(null);
        });
    }, CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [open, name, unchanged, localProblem]);

  const check = availability?.name === name ? availability : null;
  const problem = localProblem ?? (check?.state === 'problem' ? (check.problem ?? 'taken') : null);
  const error = saveError ?? (problem ? USERNAME_PROBLEM_MESSAGES[problem] : null);
  const canSave = !unchanged && !problem && !saving;

  const close = () => {
    if (saving) return;
    setValue(current);
    setAvailability(null);
    setSaveError(null);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await getServices().profile.setUsername(name);
      toast({ tone: 'success', title: 'Name changed', message: `You are now ${saved}.` });
      setSaving(false);
      setAvailability(null);
      onClose();
    } catch (err) {
      setSaving(false);
      setSaveError(refusal(err));
    }
  };

  const status =
    unchanged || problem || saveError ? null : check?.state === 'free' ? (
      <span className={styles.free}>
        <Icon name="check" /> {name} is free
      </span>
    ) : check?.state === 'checking' ? (
      <span className={styles.checking}>Checking…</span>
    ) : null;

  return (
    <Modal
      open={open}
      onClose={close}
      title="Change name"
      size="sm"
      dismissible={!saving}
      actions={
        <>
          <Button variant="cta" tone="violet" size="sm" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button variant="cta" tone="teal" size="sm" type="submit" form={formId} disabled={!canSave} loading={saving}>
            Save name
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="New name"
          value={value}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          maxLength={USERNAME_MAX + 5}
          onChange={(event) => {
            setValue(event.target.value);
            setSaveError(null);
          }}
          error={error}
          hint={`${USERNAME_MIN}–${USERNAME_MAX} letters, digits, "_" or "-". Other players see this name. You can change it once every 30 days.`}
          trailing={<span className={styles.count} aria-hidden="true">{`${[...name].length}/${USERNAME_MAX}`}</span>}
        />
        <p className={styles.status} aria-live="polite">
          {status}
        </p>
      </form>
    </Modal>
  );
}
