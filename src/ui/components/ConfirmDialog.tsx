import type { ReactNode } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Ruby confirm button for destructive actions (concede, delete deck). Implies `costly`. */
  danger?: boolean;
  /** Costly or irreversible confirm (purchase, delete, surrender): Cancel gets the initial focus,
   *  so Enter meant for the opener never confirms. */
  costly?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Yes/no question in a Modal. Cancel gets the initial focus for `danger` and `costly` confirms.
 * Like every Modal action, the buttons ignore clicks and Enter in the first 400 ms and held Enter.
 */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, costly = false, busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      dismissible={!busy}
      actions={
        <>
          <Button variant="cta" tone="violet" size="sm" onClick={onCancel} disabled={busy} autoFocus={danger || costly}>
            {cancelLabel}
          </Button>
          <Button variant="cta" tone={danger ? 'ruby' : 'teal'} size="sm" onClick={onConfirm} loading={busy} autoFocus={!(danger || costly)}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div style={{ textAlign: 'center' }}>{message}</div>
    </Modal>
  );
}
