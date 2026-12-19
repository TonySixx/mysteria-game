import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cue, type Cue, type CueMap, type CueName } from '../match/cues';
import type { LogEntry } from '../match/log/combatLog';
import { useSettings } from '../settings/settingsStore';
import { renderHud, sentOf, snapshot, type Harness } from './__fixtures__/harness';
import { CHAT_MAX_LENGTH } from './drawer/ChatView';
import { TOAST_MS } from './feedback/TableToasts';
import { HERO_INTRO_LINES } from './text';

afterEach(() => {
  vi.useRealTimers();
  useSettings.setState({ showCombatLog: true });
});

function emit<K extends CueName>(hud: Harness, name: K, params: CueMap[K], rate = 1) {
  act(() => hud.controller.cues.emit(cue(name, params) as Cue, { beatId: 1, rate }));
}

describe('turn banner', () => {
  it('announces each turn and who goes first, then goes away by itself', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    emit(hud, 'game.start', { firstSide: 'opponent', duration: 2 });
    expect(screen.getByTestId('turn-banner')).toHaveTextContent('Thorne goes first');
    emit(hud, 'turn.start', { side: 'self', turn: 1, bannerFor: 1.15 });
    expect(screen.getByTestId('turn-banner')).toHaveTextContent('Your turn');
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(screen.queryByTestId('turn-banner')).toBeNull();
    emit(hud, 'turn.start', { side: 'opponent', turn: 2, bannerFor: 0.9 });
    expect(screen.getByTestId('turn-banner')).toHaveTextContent('Thorne’s turn');
  });
});

describe('hero speech', () => {
  it('shows the intro line for its voice length and emotes at the hero', () => {
    vi.useFakeTimers();
    const hud = renderHud({ info: { voiceSeconds: (image) => (image === 'mage' ? 2 : undefined) } });
    emit(hud, 'voice.line', { side: 'self', heroImage: 'mage', line: 'intro' });
    expect(screen.getByTestId('bubble-self')).toHaveTextContent(HERO_INTRO_LINES.mage);
    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(screen.queryByTestId('bubble-self')).toBeNull();
    hud.server({ type: 'emote', side: 'opponent', emote: 'wellPlayed' });
    expect(screen.getByTestId('bubble-opponent')).toHaveTextContent('Well played!');
  });
});

describe('table toasts', () => {
  it('says a server refusal once, at the place it is about', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    hud.server({ type: 'rejected', message: 'Not enough mana.', code: 'NOT_ENOUGH_MANA' });
    const toast = screen.getByText('Not enough mana.');
    expect(toast.closest('[data-placement]')).toHaveAttribute('data-placement', 'hero:self');
    act(() => {
      vi.advanceTimersByTime(TOAST_MS + 10);
    });
    expect(hud.controller.store.getState().notices).toHaveLength(0);
    expect(screen.queryByText('Not enough mana.')).toBeNull();
  });

  it('says the client’s own refusals by the piece (not your turn → End Turn)', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    hud.set({ feedback: { kind: 'blocked', reason: 'notYourTurn', at: 5 } });
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('Not your turn!').closest('[data-placement]')).toHaveAttribute('data-placement', 'prop:endTurn');
  });

  it('says a countered spell at the caster', () => {
    const hud = renderHud();
    emit(hud, 'spell.countered', { side: 'opponent', cardId: null, by: null });
    expect(screen.getByText('Their spell was countered!').closest('[data-placement]')).toHaveAttribute('data-placement', 'hero:opponent');
  });
});

describe('target prompt', () => {
  it('reads the target class and offers to skip an optional target', () => {
    const hud = renderHud({
      snapshot: snapshot({
        hints: {
          heroPowerTargeting: { mode: 'chosen', required: true, validTargets: [], targetClass: 'friendlyMinion' },
          targeting: { c1: { mode: 'chosen', required: false, validTargets: [], targetClass: 'enemyMinion' } },
        },
      }),
    });
    hud.set({ interaction: { mode: 'heroPower', targets: [], hoverTarget: null } });
    expect(screen.getByTestId('target-prompt')).toHaveTextContent('Choose one of your minions for your hero power');
    hud.set({
      interaction: { mode: 'card', phase: 'aim', cardId: 'c1', handIndex: 0, cardType: 'unit', armed: false, targets: [], aims: true, slot: null, position: 0, overBoard: true, hoverTarget: null },
    });
    expect(screen.getByTestId('target-prompt')).toHaveTextContent('Choose an enemy minion, or play without a target');
    hud.set({ interaction: { mode: 'idle' } });
    expect(screen.queryByTestId('target-prompt')).toBeNull();
  });
});

describe('emotes', () => {
  it('sends the chosen emote, and slows the player down like the server (3, then 1 per 2 s)', () => {
    const hud = renderHud();
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Emotes' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Well played!' }));
    }
    expect(sentOf(hud.conn, 'emote')).toHaveLength(3);
    expect(screen.getByText('Slow down a little.')).toBeInTheDocument();
  });
});

describe('log and chat drawer', () => {
  const hostile = '<img src=x onerror=alert(1)>';
  const entries: LogEntry[] = [
    { id: 1, text: `${hostile} casts Fireball for 6`, segments: [{ text: hostile, style: 'opponentName' }, { text: ' casts ', style: null }, { text: 'Fireball', style: 'spellName' }, { text: ' for ', style: null }, { text: '6', style: 'damage' }, { text: '!', style: 'sparkle' }] },
    { id: 2, text: 'Plain line from an old server' },
  ];

  it('is closed by default and shows the log from data, never as HTML', () => {
    const hud = renderHud();
    hud.set({ log: entries });
    expect(screen.queryByRole('dialog', { name: 'Log and chat' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open log and chat' }));
    const drawer = screen.getByRole('dialog', { name: 'Log and chat' });
    expect(within(drawer).getByText(hostile)).toHaveAttribute('data-style', 'opponentName');
    expect(drawer.querySelector('img')).toBeNull();
    expect(within(drawer).getByText('Fireball')).toHaveAttribute('data-style', 'spellName');
    expect(within(drawer).getByText('!')).not.toHaveAttribute('data-style');
    expect(within(drawer).getByText('Plain line from an old server')).toBeInTheDocument();
    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Log and chat' })).toBeNull();
  });

  it('counts unread opponent lines, chats within the limit, and hides the log when the setting is off', () => {
    useSettings.setState({ showCombatLog: false });
    const hud = renderHud();
    hud.server({ type: 'chat', sender: 'Thorne', text: 'hi', own: false, timestamp: 1 });
    expect(screen.getByRole('button', { name: /1 new message/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Open log and chat/ }));
    const drawer = screen.getByRole('dialog', { name: 'Log and chat' });
    expect(within(drawer).queryByRole('tab', { name: 'Log' })).toBeNull();
    const input = within(drawer).getByRole('textbox', { name: 'Say something…' });
    expect(input).toHaveAttribute('maxLength', String(CHAT_MAX_LENGTH));
    fireEvent.change(input, { target: { value: 'gl hf' } });
    fireEvent.submit(input.closest('form')!);
    expect(sentOf(hud.conn, 'chat').map((c) => c.text)).toEqual(['gl hf']);
    expect(within(drawer).getByRole('switch', { name: /Mute opponent/ })).toBeInTheDocument();
  });

  it('stops a sixth line within 10 s before the server has to', () => {
    const hud = renderHud();
    fireEvent.click(screen.getByRole('button', { name: 'Open log and chat' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));
    const input = screen.getByRole('textbox', { name: 'Say something…' });
    for (let i = 0; i < 6; i++) {
      fireEvent.change(input, { target: { value: `line ${i}` } });
      fireEvent.submit(input.closest('form')!);
    }
    expect(sentOf(hud.conn, 'chat')).toHaveLength(5);
    expect(screen.getByText(/too fast/)).toBeInTheDocument();
  });
});
