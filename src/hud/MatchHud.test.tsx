import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameResult } from '../domain/snapshot';
import { renderHud, sentOf, snapshot } from './__fixtures__/harness';
import { DETAILS_AFTER_MS } from './gameover/GameOver';

afterEach(() => {
  vi.useRealTimers();
});

function over(result: GameResult) {
  return { type: 'snapshot' as const, reason: 'resync' as const, snapshot: snapshot({ result }) };
}

describe('name plates', () => {
  it('shows both players with rank, and the AI difficulty instead of a rank in AI games', () => {
    const pvp = renderHud({ info: { opponentRank: 1310, selfRank: 1225 } });
    expect(screen.getByTestId('plate-self')).toHaveTextContent('Ignis');
    expect(screen.getByTestId('plate-self')).toHaveTextContent('Rank 1225');
    expect(screen.getByTestId('plate-opponent')).toHaveTextContent('Thorne');
    expect(screen.getByTestId('plate-opponent')).toHaveTextContent('Rank 1310');
    pvp.rerender({ isAIGame: true, aiDifficulty: 'hard' });
    expect(screen.getByTestId('plate-opponent')).toHaveTextContent('AI · Hard');
    expect(screen.getByTestId('plate-opponent')).not.toHaveTextContent('Rank');
  });

  it('marks whose turn it is for screen readers', () => {
    renderHud({ snapshot: snapshot({ activeSide: 'opponent' }) });
    expect(screen.getByTestId('plate-opponent')).toHaveTextContent('Their turn');
    expect(screen.getByTestId('plate-self')).not.toHaveTextContent('Your turn');
  });

  it('drops the AI suffix from the name and takes the emote menu away once the game has ended', () => {
    const { players } = snapshot();
    const ai = snapshot({ players: { ...players, opponent: { ...players.opponent, username: 'Ragna Ironfist (AI)' } } });
    const hud = renderHud({ snapshot: ai, info: { isAIGame: true, aiDifficulty: 'easy' } });
    expect(screen.getByTestId('plate-opponent')).toHaveTextContent('Ragna Ironfist');
    expect(screen.getByTestId('plate-opponent')).not.toHaveTextContent('(AI)');
    expect(screen.getByRole('button', { name: 'Emotes' })).toBeInTheDocument();
    hud.server(over({ winner: 'self', reason: 'heroDefeated' }));
    expect(screen.queryByRole('button', { name: 'Emotes' })).toBeNull();
  });
});

describe('menu and surrender', () => {
  it('asks before surrendering and sends the surrender once', () => {
    const hud = renderHud();
    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Surrender' }));
    const confirm = screen.getByRole('dialog', { name: 'Surrender?' });
    expect(confirm).toHaveTextContent('counts like any other loss');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Surrender' }));
    expect(sentOf(hud.conn, 'surrender')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Surrendering');
  });

  it('keeps playing when the player changes their mind', () => {
    const hud = renderHud();
    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Surrender' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep playing' }));
    expect(sentOf(hud.conn, 'surrender')).toHaveLength(0);
    // Back in the menu.
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument();
  });

  it('offers settings with the legal section and the mute toggle in PvP', () => {
    const hud = renderHud({ info: { legal: <a href="/legal/terms">Terms of Service</a> } });
    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByRole('switch', { name: /Mute opponent/ }));
    expect(hud.controller.store.getState().opponentMuted).toBe(true);
    expect(within(screen.getByTestId('plate-opponent')).getByRole('img', { name: 'Muted' })).toBeInTheDocument();
    // Muted: their chat no longer arrives.
    hud.server({ type: 'chat', sender: 'Thorne', text: 'hello', own: false, timestamp: 3 });
    expect(hud.controller.store.getState().chat).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(settings).getByRole('link', { name: 'Terms of Service' })).toBeInTheDocument();
  });

  it('has no surrender once the game is over', () => {
    const hud = renderHud();
    hud.server(over({ winner: 'self', reason: 'heroDefeated' }));
    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    expect(screen.getByRole('dialog', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Surrender' })).toBeNull();
  });
});

describe('game over', () => {
  it.each([
    [{ winner: 'self', reason: 'heroDefeated' }, 'Victory', "Thorne's hero has fallen."],
    [{ winner: 'opponent', reason: 'heroDefeated' }, 'Defeat', 'Your hero has fallen.'],
    [{ winner: 'self', reason: 'surrender', surrenderedBy: 'opponent' }, 'Victory', 'Thorne surrendered.'],
    [{ winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' }, 'Defeat', 'You surrendered.'],
    [{ winner: 'self', reason: 'disconnect' }, 'Victory', 'Thorne left and did not come back in time.'],
    [{ winner: 'opponent', reason: 'disconnect' }, 'Defeat', 'You were disconnected for too long.'],
    [{ winner: 'draw', reason: 'draw' }, 'Draw', 'Both heroes fell at the same time.'],
  ] as Array<[GameResult, string, string]>)('%o shows %s with its reason', (result, title, reason) => {
    const hud = renderHud();
    hud.server(over(result));
    const layer = screen.getByTestId('game-over');
    expect(within(layer).getByRole('heading', { level: 2 })).toHaveTextContent(title);
    expect(layer).toHaveTextContent(reason);
  });

  it('names the final blow', () => {
    const hud = renderHud();
    hud.server(over({ winner: 'opponent', reason: 'heroDefeated' }));
    hud.set({
      finalBlow: {
        target: 'self',
        source: { kind: 'card', side: 'opponent', id: 'c1' },
        card: { instanceId: 'c1', name: 'Fireball', type: 'spell', rarity: 'common', manaCost: 4, effect: 'Deal 6 damage', image: 'fireball' },
        abilityName: null,
        amount: 6,
        cause: null,
      },
    });
    expect(screen.getByTestId('game-over')).toHaveTextContent('Final blow: Fireball dealing 6 damage.');
  });

  it('then shows rewards, the opponent’s last chat line and the way back to the menu', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    hud.server({ type: 'chat', sender: 'Thorne', text: 'gg', own: false, timestamp: 1 });
    hud.server({ type: 'chat', sender: 'Ignis', text: 'thanks', own: true, timestamp: 2 });
    hud.server(over({ winner: 'self', reason: 'heroDefeated' }));
    expect(screen.queryByTestId('rewards')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(DETAILS_AFTER_MS);
    });
    expect(screen.getByText('Counting your rewards…')).toBeInTheDocument();
    hud.server({
      type: 'rewards',
      rewards: {
        gold: 50,
        completedChallenges: [{ name: 'Win 3 games', rewardGold: 100 }],
        challengeProgress: [{ name: 'Cast 10 spells', progress: 7, target: 10 }],
        rank: { before: 1000, after: 1025, delta: 25 },
      } as never,
    });
    const rewards = screen.getByTestId('rewards');
    expect(rewards).toHaveTextContent('+25');
    expect(rewards).toHaveTextContent('Win 3 games');
    expect(rewards).toHaveTextContent('Claim your reward in Challenges.');
    expect(rewards).toHaveTextContent('Cast 10 spells');
    expect(screen.getByTestId('game-over')).toHaveTextContent('gg');
    expect(screen.getByTestId('game-over')).not.toHaveTextContent('thanks');
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    expect(hud.actions.leave).toHaveBeenCalledTimes(1);
  });

  it('explains a game that did not count and a result recorded later', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    hud.server(over({ winner: 'self', reason: 'surrender', surrenderedBy: 'opponent' }));
    act(() => {
      vi.advanceTimersByTime(DETAILS_AFTER_MS);
    });
    hud.server({ type: 'rewards', rewards: { gold: 0, completedChallenges: [], challengeProgress: [], countsForRewards: false, blockedReason: 'opponentLeftEarly' } as never });
    expect(screen.getByTestId('rewards')).toHaveTextContent('Your opponent left before turn 4');
    hud.server({ type: 'rewards', rewards: { gold: 0, completedChallenges: [], challengeProgress: [], recorded: false } as never });
    expect(screen.getByTestId('rewards')).toHaveTextContent('The result will be recorded shortly.');
    hud.server({ type: 'rewards', rewards: { gold: 50, completedChallenges: [], challengeProgress: [], delayed: true } as never });
    expect(screen.getByTestId('rewards')).toHaveTextContent('Your result has now been recorded.');
  });

  it('offers play again only when the screen can start one', () => {
    vi.useFakeTimers();
    const playAgain = vi.fn();
    const hud = renderHud({ actions: { playAgain } });
    hud.server(over({ winner: 'self', reason: 'heroDefeated' }));
    act(() => {
      vi.advanceTimersByTime(DETAILS_AFTER_MS);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(playAgain).toHaveBeenCalledTimes(1);
  });
});

describe('connection states', () => {
  it('leaves reconnecting to the shell banner and keeps the table as it is', () => {
    renderHud().server({ type: 'connection', status: 'reconnecting' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to menu' })).toBeNull();
  });

  it('offers the menu when the game cannot be restored, and hides once connected again', () => {
    const hud = renderHud();
    hud.server({ type: 'connection', status: 'reconnectFailed' });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not get back into the game.');
    fireEvent.click(screen.getByRole('button', { name: 'Back to menu' }));
    expect(hud.actions.leave).toHaveBeenCalled();
    hud.server({ type: 'connection', status: 'connected' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says the game ended (not a failed connection) when the server ended it while the player was away', () => {
    const hud = renderHud();
    hud.server({ type: 'notice', message: 'The game ended while you were away.' });
    hud.server({ type: 'connection', status: 'reconnectFailed' });
    expect(screen.getByRole('alert')).toHaveTextContent('The game ended while you were away.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('Could not get back');
    expect(screen.getAllByText('The game ended while you were away.')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Back to menu' })).toBeInTheDocument();
    // Later notices push the line out of the store's last few: the scrim keeps saying the game ended.
    for (let i = 0; i < 5; i++) hud.server({ type: 'notice', message: `Later ${i}` });
    expect(screen.getByRole('alert')).toHaveTextContent('The game ended while you were away.');
  });

  it('shows a move caught by a dropped link calmly, not as a refusal', () => {
    const hud = renderHud();
    hud.server({ type: 'rejected', code: 'UNKNOWN', reason: 'unconfirmed', message: 'Connection lost — checking your last action.' });
    expect(screen.getByText('Connection lost — checking your last action.').closest('[data-tone]')).toHaveAttribute('data-tone', 'info');
    hud.server({ type: 'rejected', code: 'UNKNOWN', reason: 'offline', message: 'Not sent: you are offline.' });
    expect(screen.getByText('Not sent: you are offline.').closest('[data-tone]')).toHaveAttribute('data-tone', 'refused');
  });
  it('counts the opponent’s reconnect window down live and says when they are back', () => {
    vi.useFakeTimers();
    const hud = renderHud();
    hud.server({ type: 'opponentConnection', status: 'disconnected', secondsLeft: 30 });
    expect(screen.getByTestId('opponent-disconnected')).toHaveTextContent('Thorne disconnected.');
    expect(screen.getByTestId('opponent-countdown')).toHaveTextContent('30 s');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId('opponent-countdown')).toHaveTextContent('25 s');
    hud.server({ type: 'opponentConnection', status: 'reconnected' });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.queryByTestId('opponent-disconnected')).toBeNull();
    expect(screen.getByText('Thorne is back.')).toBeInTheDocument();
  });
});

describe('keyboard', () => {
  it('keeps Space and Enter on HUD buttons and every key in HUD dialogs away from the board', () => {
    const board = vi.fn();
    window.addEventListener('keydown', board);
    try {
      renderHud();
      const flag = screen.getByRole('button', { name: 'Game menu' });
      fireEvent.keyDown(flag, { key: ' ' });
      fireEvent.keyDown(flag, { key: 'Enter' });
      expect(board).not.toHaveBeenCalled();
      fireEvent.keyDown(flag, { key: 'e' });
      expect(board).toHaveBeenCalledTimes(1);
      fireEvent.click(flag);
      fireEvent.keyDown(screen.getByRole('button', { name: 'Settings' }), { key: 'e' });
      expect(board).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', board);
    }
  });
});
