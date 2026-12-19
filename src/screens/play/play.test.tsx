import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteTable, routeTable, setRouteTable, useLocation } from '../../app/router';
import { setServices } from '../../data';
import { createFakeServices, fakeDeck, FAKE_USER_ID, type FakeWorld } from '../menu/fakeServices';
import { markTutorialDone } from '../tutorial/progress';
import { createFakePlaySession, fakeGameStart, sessionError, type FakePlaySession } from './fakePlaySession';
import { setGameSessionOverride } from './gameSession';
import PlayAIScreen from './PlayAIScreen';
import PlayOnlineScreen from './PlayOnlineScreen';
import { PLAYERS_PAGE, PRESENCE_LABELS, sortPlayers } from './presence';
import { AI_FAILED_MESSAGE, AI_TIMEOUT_MESSAGE, startErrorNotice } from './sessionCopy';
import type { OnlinePlayer } from './sessionTypes';
import { VERSUS_MS } from './versus';

function install(world: Partial<FakeWorld> = {}, status: Parameters<typeof createFakePlaySession>[0] = {}): FakePlaySession {
  setServices(createFakeServices(world).services, { cached: true });
  const session = createFakePlaySession(status);
  setGameSessionOverride(session);
  return session;
}

const player = (i: number, overrides: Partial<OnlinePlayer> = {}): OnlinePlayer => ({ userId: `u${i}`, username: `Player${i}`, rank: 1000 + i, status: 'online', isSelf: false, ...overrides });

beforeEach(() => {
  markTutorialDone(FAKE_USER_ID);
});

/** The app's routes plus a stand-in for WP-MATCH's `match.game`. */
function withMatchRoute() {
  const defs = [...routeTable().all(), { id: 'match.game', path: '/match', load: () => new Promise<never>(() => undefined) }];
  setRouteTable(new RouteTable(defs));
}

afterEach(() => {
  setRouteTable(null);
  setServices(null);
  setGameSessionOverride(null);
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PlayAIScreen', () => {
  it('offers three opponents with their texts and rewards, and the deck the player brings', async () => {
    install();
    render(<PlayAIScreen />);
    expect(screen.getByRole('heading', { name: 'Choose your opponent' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Opponents' });
    expect(within(list).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByText('Win: 15 gold')).toBeInTheDocument();
    expect(screen.getByText('Win: 40 gold')).toBeInTheDocument();
    expect(await screen.findByText('Starter Deck')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Hard/ })).toBeEnabled());
  });

  it('refuses clearly without an active deck and points to the Deck Builder', async () => {
    install({ decks: [fakeDeck({ isActive: false })] });
    render(<PlayAIScreen />);
    expect(await screen.findByText('You need to select an active deck before starting a game!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open the Deck Builder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Easy/ })).toBeDisabled();
  });

  it('refuses an incomplete active deck', async () => {
    install({ decks: [fakeDeck({ cards: [{ cardId: 1, quantity: 12 }] })] });
    render(<PlayAIScreen />);
    expect(await screen.findByText(/has 12 of 30 cards/)).toBeInTheDocument();
  });

  it('waits for the game server before allowing a start', async () => {
    install({}, { connection: 'connecting' });
    render(<PlayAIScreen />);
    expect(await screen.findByText('Connecting to server…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Medium/ })).toBeDisabled();
  });

  it('starts the chosen difficulty, shows the VS moment and opens the match', async () => {
    withMatchRoute();
    const session = install();
    render(<PlayAIScreen />);
    const hard = await screen.findByRole('button', { name: /Hard/ });
    await waitFor(() => expect(hard).toBeEnabled());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(hard);
    expect(session.calls).toContain('startAIGame:hard');
    expect(screen.getByText(/Finding your opponent/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Easy/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    await act(async () => session.resolveStart({ ok: true, start: fakeGameStart({ ai: true, difficulty: 'hard', opponent: 'AI Seer' }) }));
    expect(screen.getByRole('alertdialog', { name: 'Lumen versus AI Seer' })).toBeInTheDocument();
    expect(screen.getByText('AI opponent · Hard')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(VERSUS_MS + 50);
    });
    expect(useLocation.getState().pathname).toBe('/match');
  });

  it('shows the PARITY texts for a timeout and a failure, with a retry', async () => {
    const session = install();
    render(<PlayAIScreen />);
    const easy = await screen.findByRole('button', { name: /Easy/ });
    await waitFor(() => expect(easy).toBeEnabled());
    fireEvent.click(easy);
    await act(async () => session.resolveStart({ ok: false, error: sessionError('timeout') }));
    expect(screen.getByRole('alert')).toHaveTextContent(AI_TIMEOUT_MESSAGE);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(session.calls.filter((c) => c === 'startAIGame:easy')).toHaveLength(2);
    await act(async () => session.resolveStart({ ok: false, error: sessionError('serverError', 'boom') }));
    expect(screen.getByRole('alert')).toHaveTextContent(AI_FAILED_MESSAGE);
  });

  it('does not start an AI game while searching online: cancel first', async () => {
    const session = install({}, { activity: { kind: 'searching', since: 0 } });
    render(<PlayAIScreen />);
    expect(await screen.findByText(/Cancel that search to play against the AI/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Easy/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel search' }));
    expect(session.calls).toContain('cancelSearch');
    await waitFor(() => expect(screen.getByRole('button', { name: /Easy/ })).toBeEnabled());
  });

  it('offers to resume a game the server still holds', async () => {
    withMatchRoute();
    const session = install();
    render(<PlayAIScreen />);
    const easy = await screen.findByRole('button', { name: /Easy/ });
    await waitFor(() => expect(easy).toBeEnabled());
    fireEvent.click(easy);
    await act(async () => session.resolveStart({ ok: false, error: sessionError('alreadyInGame', 'You are already in a game.') }));
    fireEvent.click(screen.getByRole('button', { name: 'Resume game' }));
    expect(useLocation.getState().pathname).toBe('/match');
  });

  it('asks for the Terms when the server requires them, then tries again', async () => {
    const session = install();
    render(<PlayAIScreen />);
    const easy = await screen.findByRole('button', { name: /Easy/ });
    await waitFor(() => expect(easy).toBeEnabled());
    fireEvent.click(easy);
    await act(async () => session.resolveStart({ ok: false, error: sessionError('legalAcceptanceRequired') }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Please accept the current Terms of Service to play.')).toBeInTheDocument();
  });
});

describe('PlayOnlineScreen', () => {
  it('searches with elapsed time and cancels', async () => {
    const session = install();
    render(<PlayOnlineScreen />);
    const find = await screen.findByRole('button', { name: 'Find Game' });
    await waitFor(() => expect(find).toBeEnabled());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(find);
    expect(session.calls).toContain('findGame');
    expect(screen.getByText('Searching for an opponent…')).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect(screen.getByText(/^0:0[3-4]$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel search' }));
    expect(session.calls).toContain('cancelSearch');
    expect(await screen.findByRole('button', { name: 'Find Game' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cancels the search when the player leaves the screen', async () => {
    const session = install();
    const { unmount } = render(<PlayOnlineScreen />);
    const find = await screen.findByRole('button', { name: 'Find Game' });
    await waitFor(() => expect(find).toBeEnabled());
    fireEvent.click(find);
    unmount();
    expect(session.calls).toContain('cancelSearch');
  });

  it('shows the opponent when one is found', async () => {
    withMatchRoute();
    const session = install();
    render(<PlayOnlineScreen />);
    const find = await screen.findByRole('button', { name: 'Find Game' });
    await waitFor(() => expect(find).toBeEnabled());
    fireEvent.click(find);
    await act(async () => session.resolveStart({ ok: true, start: fakeGameStart({ opponent: 'Morrow' }) }));
    expect(screen.getByRole('alertdialog', { name: 'Lumen versus Morrow' })).toBeInTheDocument();
    expect(screen.getByText('Online duel')).toBeInTheDocument();
  });

  it.each([
    ['rateLimited', undefined, /Too many requests/],
    ['alreadyInGame', 'already_in_game', /already in a game/],
    ['serverError', 'not_authenticated', /sign-in has expired/],
    ['busy', 'already_searching', /^You are already searching for a game\.$/],
    ['versionRejected', undefined, /new version of the game/],
  ] as const)('explains a refused search (%s %s)', async (code, details, text) => {
    const session = install();
    render(<PlayOnlineScreen />);
    const find = await screen.findByRole('button', { name: 'Find Game' });
    await waitFor(() => expect(find).toBeEnabled());
    fireEvent.click(find);
    await act(async () => session.resolveStart({ ok: false, error: sessionError(code, '', details) }));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("shows the server's own sentence for a refusal it explains", async () => {
    const session = install();
    render(<PlayOnlineScreen />);
    const find = await screen.findByRole('button', { name: 'Find Game' });
    await waitFor(() => expect(find).toBeEnabled());
    fireEvent.click(find);
    await act(async () => session.resolveStart({ ok: false, error: sessionError('rateLimited', 'Slow down a little: too many game requests.') }));
    expect(screen.getByText('Slow down a little: too many game requests.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lists online players with rank and status, live', async () => {
    const session = install();
    session.setPlayers([player(0, { username: 'Lumen', isSelf: true }), player(1, { status: 'searching' }), player(2, { status: 'inGame' })]);
    render(<PlayOnlineScreen />);
    const table = screen.getByRole('table', { name: 'Online players' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('Lumen (you)');
    expect(rows[2]).toHaveTextContent(PRESENCE_LABELS.searching);
    expect(rows[3]).toHaveTextContent(PRESENCE_LABELS.inGame);
    act(() => session.setPlayers([player(0, { username: 'Lumen', isSelf: true })]));
    expect(screen.getByText('No other players are online right now.')).toBeInTheDocument();
  });

  it('pages a long list of players', () => {
    const session = install();
    session.setPlayers(Array.from({ length: 180 }, (_, i) => player(i)));
    render(<PlayOnlineScreen />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(PLAYERS_PAGE + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 180 players' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(181);
  });

  it('offers to return to a running game on entry', async () => {
    const session = install();
    render(<PlayOnlineScreen />);
    await waitFor(() => expect(session.calls).toContain('attemptReconnect'));
    act(() => session.setStatus({ activity: { kind: 'inGame', gameId: 'g9', isAIGame: false, attached: false, over: false } }));
    expect(await screen.findByRole('dialog', { name: 'Game in progress' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return to game' })).toBeInTheDocument();
  });
});

describe('session texts', () => {
  it('sorts you first, then searching players, then by rank', () => {
    const sorted = sortPlayers([player(1, { rank: 900 }), player(2, { status: 'inGame', rank: 2000 }), player(3, { status: 'searching', rank: 800 }), player(4, { isSelf: true, status: 'inGame' })]);
    expect(sorted.map((p) => p.userId)).toEqual(['u4', 'u3', 'u1', 'u2']);
  });

  it('keeps a loadout refusal in the server\'s words without a pointless Try again (review L5)', () => {
    const notice = startErrorNotice(sessionError('serverError', 'You cannot play right now.', 'invalid_loadout'), 'ai');
    expect(notice).toMatchObject({ message: 'You cannot play right now.', action: null });
    expect(startErrorNotice(sessionError('serverError', 'boom', 'server_error'), 'ai')).toMatchObject({ message: AI_FAILED_MESSAGE, action: 'retry' });
    expect(startErrorNotice(sessionError('busy', 'Another game request is already running.', 'already_searching'), 'ai')).toMatchObject({ message: 'You are already searching for a game.', action: 'cancelSearch' });
  });

  it('says nothing for a cancelled search', () => {
    expect(startErrorNotice(sessionError('cancelled'), 'online')).toBeNull();
  });

});
