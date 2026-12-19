import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setUiSoundPlayer } from '../sound';
import { Button } from './Button';
import { Modal } from './Modal';
import { Tabs } from './Tabs';
import { ToastHost } from './Toast';
import { toast, toastError, useToasts } from './toastStore';
import { Toggle } from './Toggle';

afterEach(() => {
  setUiSoundPlayer(null);
  useToasts.getState().clear();
});

describe('Button', () => {
  it('plays confirm for primary and click for secondary buttons', async () => {
    const played: string[] = [];
    setUiSoundPlayer((id) => played.push(id));
    render(
      <>
        <Button variant="cta">Save</Button>
        <Button variant="cta" tone="violet">
          Cancel
        </Button>
      </>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(played.filter((id) => id !== 'ui.hover')).toEqual(['ui.confirm', 'ui.click']);
  });
  it('is busy and inert while loading', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Buy
      </Button>,
    );
    const button = screen.getByRole('button', { name: /Buy/ });
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Modal', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          open
        </button>
        <Modal open={open} onClose={() => setOpen(false)} title="Reward">
          <button type="button">inside</button>
        </Modal>
      </>
    );
  }
  it('is a labelled dialog, traps Tab, closes on Escape and restores focus', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'open' });
    await userEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Reward' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(screen.getByRole('button', { name: 'inside' })).toHaveFocus();
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});

describe('Tabs and Toggle', () => {
  it('moves between tabs with arrow keys', async () => {
    function T() {
      const [v, setV] = useState<'a' | 'b' | 'c'>('a');
      return (
        <Tabs
          label="Sections"
          value={v}
          onChange={setV}
          items={[
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B', disabled: true },
            { id: 'c', label: 'C' },
          ]}
        />
      );
    }
    render(<T />);
    await userEvent.click(screen.getByRole('tab', { name: 'A' }));
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'C' })).toHaveFocus();
  });
  it('toggle is a switch with state', async () => {
    function T() {
      const [on, setOn] = useState(false);
      return <Toggle label="Mute" checked={on} onChange={setOn} />;
    }
    render(<T />);
    const sw = screen.getByRole('switch', { name: 'Mute' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });
});

describe('toasts', () => {
  it('shows plain text, replaces by key, and uses alert for errors', () => {
    render(<ToastHost />);
    act(() => {
      toast({ message: '<b>hi</b>', key: 'k' });
      toast({ message: 'second', key: 'k' });
      toastError({ code: 'network', message: "Can't reach the server." });
      toastError(new Error(''), 'Fallback text');
    });
    expect(screen.queryByText('<b>hi</b>')).toBeNull();
    expect(screen.getByText('second')).toBeInTheDocument();
    expect(screen.getAllByRole('alert').map((n) => n.textContent)).toEqual([expect.stringContaining("Can't reach the server."), expect.stringContaining('Fallback text')]);
  });
});

describe('dialog focus return (review-decks M5)', () => {
  it('returns focus to the opener after a ConfirmDialog with an autoFocus button closes', async () => {
    const { ConfirmDialog } = await import('./ConfirmDialog');
    function Harness() {
      const [open, setOpen] = useState(false);
      const [busy, setBusy] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Delete deck
          </button>
          <button type="button" onClick={() => setBusy((b) => !b)} data-testid="busy">
            busy
          </button>
          <ConfirmDialog open={open} title="Delete?" message="Gone for good." confirmLabel="Delete" busy={busy} onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />
        </>
      );
    }
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Delete deck' });
    await userEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
