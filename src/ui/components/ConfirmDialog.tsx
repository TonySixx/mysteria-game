import type { ReactNode } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Ruby confirm button for destructive actions (concede, delete deck). */
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Yes/no question in a Modal. Cancel gets the initial focus for destructive confirms. */
export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, busy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      dismissible={!busy}
      actions={
        <>
          <Button variant="cta" tone="violet" size="sm" onClick={onCancel} disabled={busy} autoFocus={danger}>
            {cancelLabel}
          </Button>
          <Button variant="cta" tone={danger ? 'ruby' : 'teal'} size="sm" onClick={onConfirm} loading={busy} autoFocus={!danger}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div style={{ textAlign: 'center' }}>{message}</div>
    </Modal>
  );
}
