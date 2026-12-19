import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Intent } from '../../domain/intents';
import type { MatchMessage } from '../GameConnection';
import { FakeClock, FakeLink } from '../testing/fakes';
import { fillerEvents, wev, wireHandCard, wireState, wireUnit } from '../testing/wire';
import { SocketGameConnection } from './SocketGameConnection';

const CARD = 'card00000001';
const UNIT = 'unit00000001';
const started = [wev(1, 'gameStarted', { firstPlayer: 'self' }), wev(2, 'turnStarted', { player: 'self', turnNumber: 1 })];

function setup(opts: { isAIGame?: boolean | null; echo?: boolean } = {}) {
  const clock = new FakeClock();
  const link = new FakeLink();
  const onGameOver = vi.fn();
  const conn = new SocketGameConnection({ gameId: 'game-1', isAIGame: opts.isAIGame ?? false, link, timers: clock, onGameOver, echo: opts.echo });
  const messages: MatchMessage[] = [];
  return { clock, link, conn, messages, onGameOver, listen: () => conn.subscribe((m) => messages.push(m)) };
}

/** A state of seq `seq` (events given), with our card and unit so intents translate. */
function state(seq: number, events: unknown[] = [], extra: Record<string, unknown> = {}, current: 0 | 1 = 0) {
  return wireState({
    seq,
    events,
    current,
    extra,
    self: { hand: [wireHandCard({ instanceId: CARD, manaCost: 1 })], field: [wireUnit({ instanceId: UNIT })] },
  });
}

const play = (id = 'i1'): Intent => ({ type: 'playCard', intentId: id, cardId: CARD, handIndex: 0 });
const attackHero = (id = 'a1'): Intent => ({ type: 'attack', intentId: id, attackerId: UNIT, target: { kind: 'hero', side: 'opponent' } });
const types = (messages: MatchMessage[]) => messages.map((m) => m.type);

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => errorSpy.mockRestore());

describe('SocketGameConnection: stream', () => {
  it('queues messages until the first subscriber, and starts later subscribers from a snapshot (A1)', () => {
    const t = setup();
    t.conn.receive('gameState', state(2, started));
    expect(t.messages).toEqual([]);
    t.listen();
    expect(t.messages[0]).toMatchObject({ type: 'snapshot', reason: 'join' });
    expect((t.messages[0] as { intro?: unknown[] }).intro).toHaveLength(2);
    const late: MatchMessage[] = [];
    t.conn.subscribe((m) => late.push(m));
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ type: 'snapshot', reason: 'resync' });
  });

  it('turns continuing states into batches and drops late duplicates', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(4, fillerEvents(3, 2)));
    t.conn.receive('gameState', state(3, fillerEvents(3, 1)));
    expect(types(t.messages)).toEqual(['snapshot', 'batch']);
    expect(t.conn.lastSeq).toBe(4);
  });

  it('reports and repairs malformed messages (B3)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', { nonsense: true });
    t.conn.receive('gameState', wireState({ seq: 3, self: { field: [{ name: 'no id' }] } }));
    expect(t.conn.stats.malformed).toBe(2);
    expect(t.link.names()).toContain('resync');
    expect(errorSpy).toHaveBeenCalled();
  });

  it('fetches the missing events of a gap before snapping (B2)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(6, fillerEvents(5, 2)));
    expect(t.link.last('resync')).toEqual({ lastEventSeq: 2 });
    expect(types(t.messages)).toEqual(['snapshot']);
    t.conn.receive('gameState', state(7, fillerEvents(7, 1))); // still beyond: held
    t.conn.receive('gameState', state(6, fillerEvents(3, 4))); // the answer: 3..6
    expect(types(t.messages)).toEqual(['snapshot', 'batch', 'batch']);
    const [, first, second] = t.messages as Array<Extract<MatchMessage, { type: 'batch' }>>;
    expect(first.events.map((e) => e.seq)).toEqual([3, 4, 5, 6]);
    expect(second.events.map((e) => e.seq)).toEqual([7]);
    expect(t.conn.stats).toMatchObject({ gapsRecovered: 1, gapFallbacks: 0 });
  });

  it('snaps to the snapshot when the missing events do not come', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(9, fillerEvents(8, 2)));
    t.clock.advance(2500);
    expect(t.messages[1]).toMatchObject({ type: 'snapshot', reason: 'resync' });
    expect(t.conn.lastSeq).toBe(9);
    expect(t.conn.stats.gapFallbacks).toBe(1);
  });

  it("answers the match layer's resync from its own lastSeq (WP-MATCH item 5)", () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(5, fillerEvents(3, 3)));
    t.conn.requestResync(3);
    expect(t.link.last('resync')).toEqual({ lastEventSeq: 3 });
    t.conn.receive('gameState', state(5, fillerEvents(4, 2)));
    const batch = t.messages[t.messages.length - 1] as Extract<MatchMessage, { type: 'batch' }>;
    expect(batch.events.map((e) => e.seq)).toEqual([4, 5]);
  });
});

describe('SocketGameConnection: intents', () => {
  function ready(extra: Record<string, unknown> = {}, echo = false) {
    const t = setup({ echo });
    t.listen();
    t.conn.receive('gameState', state(2, started, extra));
    t.messages.length = 0;
    return t;
  }

  it('sends a request id and takes a state with events as accepted', () => {
    const t = ready();
    t.conn.send(play());
    expect(t.link.last('playCard')).toMatchObject({ cardIndex: 0, destinationIndex: null, requestId: expect.any(Number) });
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })]));
    t.clock.advance(10_000);
    expect(types(t.messages)).toEqual(['batch']);
  });

  it('takes the first event-less reply as the refusal, with the reason (A2)', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.conn.receive('gameState', state(2, [], { notification: { message: 'Not enough mana!', forPlayer: 0 } }));
    expect(t.messages[0]).toEqual({ type: 'rejected', intentId: 'p1', code: 'NOT_ENOUGH_MANA', reason: 'notEnoughMana', message: 'Not enough mana!' });
    t.conn.send(play('p2'));
    t.conn.receive('gameState', state(2)); // strict validation: no reason
    expect(t.messages.find((m) => m.type === 'rejected' && m.intentId === 'p2')).toMatchObject({ code: 'INVALID_REQUEST', reason: 'invalid' });
  });

  it('does not repeat a notification the server never clears (A3)', () => {
    const t = ready();
    const stale = { notification: { message: 'Not enough mana!', forPlayer: 0 } };
    t.conn.send(play('p1'));
    t.conn.receive('gameState', state(2, [], stale));
    t.conn.send(play('p2'));
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], stale));
    t.conn.receive('gameState', state(4, [wev(4, 'turnEnded', { player: 'self' })], stale));
    expect(types(t.messages)).toEqual(['rejected', 'batch', 'batch', 'batch']);
    expect(t.messages.filter((m) => m.type === 'rejected')).toHaveLength(1);
  });

  it('dedupes agreed notifications by id', () => {
    const t = ready();
    const n = { notification: { id: 4, text: 'Card "X" was burned because your hand was full!' } };
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], n));
    t.conn.receive('gameState', state(4, [wev(4, 'turnEnded', { player: 'self' })], n));
    expect(t.messages.filter((m) => m.type === 'notice')).toHaveLength(1);
  });

  it('puts the refusal before unrelated events of the same reply (Hand of Fate, §2.2)', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], { notification: { message: 'Your field is full!', forPlayer: 0 } }));
    expect(types(t.messages)).toEqual(['rejected', 'batch']);
    expect(t.messages[0]).toMatchObject({ intentId: 'p1', code: 'BOARD_FULL', reason: 'boardFull' });
  });

  it('matches answers by the echoed request id (replies / replyTo)', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.conn.send(attackHero('a1'));
    const [p1, a1] = [t.link.last('playCard'), t.link.last('attack')] as Array<{ requestId: number }>;
    t.conn.receive('gameState', state(2, [], { replies: [{ requestId: a1.requestId, ok: false, code: 'TAUNT_BLOCKS', text: 'x' }] }));
    expect(t.messages).toEqual([{ type: 'rejected', intentId: 'a1', code: 'TAUNT_BLOCKS', reason: 'mustAttackTaunt', message: 'You must attack a Taunt unit first!' }, expect.objectContaining({ type: 'batch' })]);
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], { replyTo: p1.requestId }));
    t.clock.advance(10_000);
    expect(t.messages.filter((m) => m.type === 'rejected')).toHaveLength(1);
    // Once the server echoes ids, a state without an echo answers nothing of ours.
    t.conn.send(play('p3'));
    t.conn.receive('gameState', state(4));
    expect(t.messages.filter((m) => m.type === 'rejected')).toHaveLength(1);
  });

  it('maps legacy error strings and echoed errors to the right intent', () => {
    const t = ready();
    t.conn.send(attackHero('a1'));
    t.conn.receive('error', 'Tato jednotka již v tomto kole útočila!');
    expect(t.messages[0]).toEqual({ type: 'rejected', intentId: 'a1', code: 'UNIT_CANNOT_ATTACK', reason: 'alreadyAttacked', message: 'This unit has already attacked this turn!' });
    t.conn.send(play('p1'));
    t.conn.send({ type: 'heroPower', intentId: 'h1' });
    const h1 = t.link.last('useHeroAbility') as { requestId: number };
    t.conn.receive('error', { message: 'Hero ability already used this turn!', code: 'ABILITY_ALREADY_USED', replyTo: h1.requestId });
    expect(t.messages[1]).toMatchObject({ intentId: 'h1', code: 'ABILITY_ALREADY_USED', reason: 'heroPowerUsed' });
  });

  it('bounces unanswered intents after the timeout and resyncs', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.clock.advance(5000);
    expect(t.messages).toEqual([{ type: 'rejected', intentId: 'p1', code: 'TIMEOUT', reason: 'timeout', message: expect.any(String) }]);
    expect(t.link.names()).toContain('resync');
    expect(t.conn.stats.timeouts).toBe(1);
  });

  it('refuses locally what the server would ignore or cannot get', () => {
    const t = ready();
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], {}, 1));
    t.conn.send({ type: 'endTurn', intentId: 'e1' });
    expect(t.messages.pop()).toMatchObject({ type: 'rejected', intentId: 'e1', code: 'NOT_YOUR_TURN', reason: 'notYourTurn' });
    t.conn.setLink('reconnecting');
    t.conn.send({ type: 'chat', intentId: 'c1', text: 'hi' });
    expect(t.messages.pop()).toMatchObject({ type: 'rejected', intentId: 'c1', code: 'UNKNOWN', reason: 'offline' });
  });

  it('frees intents in flight when the link drops: their fate is checked, not "not sent" (L2)', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.conn.setLink('reconnecting');
    expect(types(t.messages)).toEqual(['rejected', 'connection']);
    expect(t.messages[0]).toMatchObject({ intentId: 'p1', code: 'UNKNOWN', reason: 'unconfirmed', message: 'Connection lost — checking your last action.' });
    // Nothing was in flight: sending while away is refused as not sent.
    t.conn.send(play('p2'));
    expect(t.messages.at(-1)).toMatchObject({ intentId: 'p2', reason: 'offline' });
  });

  it('on protocol 2 never answers by order: refusals without our id leave the moves in flight alone (M1)', () => {
    const t = ready({}, true);
    t.conn.send({ type: 'endTurn', intentId: 'e1' });
    t.conn.send({ type: 'emote', intentId: 'm1', emote: 'wow' });
    const endTurnId = (t.link.last('endTurn') as { requestId: number }).requestId;
    const emoteId = (t.link.last('emote') as { requestId: number }).requestId;
    expect([typeof endTurnId, typeof emoteId]).toEqual(['number', 'number']);
    // The meta guard refuses a chat flood: no reply id, so no move of ours is meant.
    t.conn.receive('error', { code: 'RATE_LIMITED', message: 'Too many requests' });
    expect(t.messages).toEqual([expect.objectContaining({ type: 'rejected', reason: 'rateLimited' })]);
    expect(t.messages[0]).not.toHaveProperty('intentId');
    // The emote's own refusal names it; an unchanged state with a coded notice names nobody.
    t.conn.receive('gameState', state(2, [], { replies: [{ requestId: emoteId, ok: false, code: 'RATE_LIMITED', text: 'Too many emotes' }], replyTo: emoteId }));
    t.conn.receive('gameState', state(2, [], { notification: { id: 7, code: 'NOT_YOUR_TURN', text: 'Not your turn!' } }));
    expect(t.messages.filter((m) => m.type === 'rejected').map((m) => m.type === 'rejected' && [m.intentId ?? null, m.reason])).toEqual([
      [null, 'rateLimited'],
      ['m1', 'rateLimited'],
      [null, 'notYourTurn'],
    ]);
    // The End Turn is still in flight and is accepted by its own reply.
    t.conn.receive('gameState', state(3, [wev(3, 'turnEnded', { player: 'self' })], { replies: [{ requestId: endTurnId, ok: true }], replyTo: endTurnId }));
    expect(t.messages.at(-1)).toMatchObject({ type: 'batch', accepted: ['e1'] });
    expect(t.clock.pending).toBe(0);
  });

  it('emotes and the end of the game: no toast for one in flight, GAME_OVER for one sent after', () => {
    const t = ready({}, true);
    t.conn.send({ type: 'emote', intentId: 'm1', emote: 'wow' });
    const emoteId = (t.link.last('emote') as { requestId: number }).requestId;
    const over = state(3, [wev(3, 'gameOver', { winner: 'self', reason: 'heroDefeated' })], { gameOver: true, winner: 0, gameOverReason: 'heroDefeated' });
    t.conn.receive('gameState', over);
    // The end settles every move in flight silently; the server's later GAME_OVER refusal of the
    // emote (v2, PROTOCOL §2.4: emotes are not relayed after the end) then answers nothing.
    t.conn.receive('gameState', { ...over, events: [], replies: [{ requestId: emoteId, ok: false, code: 'GAME_OVER', text: 'The game is over.' }], replyTo: emoteId, notification: { id: 9, code: 'GAME_OVER', text: 'The game is over.' } });
    expect(t.messages.filter((m) => m.type === 'rejected' || m.type === 'notice')).toEqual([]);
    // After the end an emote is refused locally (code GAME_OVER) and never sent.
    t.conn.send({ type: 'emote', intentId: 'm2', emote: 'wow' });
    expect(t.link.names().filter((n) => n === 'emote')).toHaveLength(1);
    expect(t.messages.at(-1)).toMatchObject({ type: 'rejected', intentId: 'm2', reason: 'gameOver' });
    expect(t.clock.pending).toBe(0);
  });

  it('releases the timers of moves in flight on close', () => {
    const t = ready({}, true);
    t.conn.send(play('p1'));
    t.conn.send({ type: 'endTurn', intentId: 'e1' });
    expect(t.clock.pending).toBe(2);
    t.conn.close();
    expect(t.clock.pending).toBe(0);
  });

  it('says the game ended while away when the server has no game to return to (M3)', () => {
    const t = ready();
    t.conn.setLink('reconnecting');
    t.conn.setLink('reconnectFailed');
    expect(t.messages.slice(-2)).toEqual([
      { type: 'notice', message: 'The game ended while you were away.' },
      { type: 'connection', status: 'reconnectFailed' },
    ]);
  });

  it('does not take a resync answer for a refusal', () => {
    const t = ready();
    t.conn.requestResync(2);
    t.conn.send(play('p1'));
    t.conn.receive('gameState', state(2)); // the resync answer
    expect(t.messages).toEqual([expect.objectContaining({ type: 'batch' })]);
    t.conn.receive('gameState', state(2)); // the refusal
    expect(t.messages[1]).toMatchObject({ type: 'rejected', intentId: 'p1' });
  });
});

describe('SocketGameConnection: link, end and side messages', () => {
  it('resumes after a reconnect and swallows the immediate resync request (B1)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.setLink('reconnecting');
    t.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(4, fillerEvents(3, 2)) });
    expect(types(t.messages)).toEqual(['snapshot', 'connection', 'batch', 'connection']);
    expect(t.messages[3]).toEqual({ type: 'connection', status: 'connected' });
    t.conn.requestResync(4);
    expect(t.link.names()).not.toContain('resync');
  });

  it('reports the end once and refuses moves afterwards (no gameEnded: the server sets presence)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    const over = state(3, [wev(3, 'gameOver', { winner: 'self', reason: 'surrender', surrenderedBy: 'opponent' })], { gameOver: true, winner: 0, gameOverReason: 'surrender', surrenderedBy: 'opponent' });
    t.conn.receive('gameState', over);
    t.conn.receive('gameState', over);
    expect(t.onGameOver).toHaveBeenCalledTimes(1);
    t.conn.send(play('late'));
    expect(t.messages.pop()).toMatchObject({ intentId: 'late', code: 'GAME_OVER', reason: 'gameOver' });
    t.conn.close();
    expect(t.link.names()).not.toContain('gameEnded');
  });

  it('decides chat ownership by the server side, else by name (B4)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('chatMessage', { sender: 'test_remake_1', message: 'hi', timestamp: 5, senderSide: 'opponent' });
    t.conn.receive('chatMessage', { sender: 'test_remake_1', message: 'me', timestamp: 6 });
    expect(t.messages.slice(1)).toEqual([
      { type: 'chat', sender: 'test_remake_1', text: 'hi', own: false, timestamp: 5 },
      { type: 'chat', sender: 'test_remake_1', text: 'me', own: true, timestamp: 6 },
    ]);
  });

  it('relays opponent link, emotes and rewards', () => {
    const t = setup();
    t.listen();
    t.conn.receive('opponentDisconnected', { remainingTime: 30 });
    t.conn.receive('opponentReconnected', undefined);
    t.conn.receive('gameOver', { winner: 0, reason: 'opponent_disconnected' });
    t.conn.receive('emote', { player: 'opponent', emote: 'well_played' });
    t.conn.receive('emote', { player: 'opponent', emote: 'nope' });
    t.conn.receive('rewardEarned', { gold: 25, completedChallenges: [], challengeProgress: [] });
    expect(t.messages).toEqual([
      { type: 'opponentConnection', status: 'disconnected', secondsLeft: 30 },
      { type: 'opponentConnection', status: 'reconnected' },
      { type: 'opponentConnection', status: 'abandoned' },
      { type: 'emote', side: 'opponent', emote: 'wellPlayed' },
      { type: 'rewards', rewards: { gold: 25, completedChallenges: [], challengeProgress: [] } },
    ]);
  });

  it('ignores states of other games and survives throwing listeners', () => {
    const t = setup();
    t.conn.subscribe(() => {
      throw new Error('boom');
    });
    t.listen();
    t.conn.receive('gameState', { ...state(2, started), gameId: 'other' });
    expect(t.messages).toEqual([]);
    expect(() => t.conn.receive('gameState', state(2, started))).not.toThrow();
    expect(t.messages).toHaveLength(1);
  });
});

describe('SocketGameConnection: ordering, correlation and resync (WP-MATCH review items)', () => {
  /** Every delivered board message continues the previous one; seq never goes back. */
  function expectOrdered(messages: MatchMessage[]) {
    let last: number | null = null;
    for (const m of messages) {
      if (m.type !== 'batch' && m.type !== 'snapshot') continue;
      if (last !== null) expect(m.snapshot.seq).toBeGreaterThanOrEqual(last);
      if (m.type === 'batch' && last !== null) {
        if (m.events.length === 0) expect(m.snapshot.seq).toBe(last);
        else {
          expect(m.events[0].seq).toBe(last + 1);
          expect(m.events.at(-1)?.seq).toBe(m.snapshot.seq);
        }
      }
      last = m.snapshot.seq;
    }
  }
  const resyncs = (t: ReturnType<typeof setup>) => t.link.sent.filter((s) => s.name === 'resync');
  const requestIdOfLast = (t: ReturnType<typeof setup>) => (t.link.sent.at(-1)?.payload as { requestId: number }).requestId;

  it('never delivers an older or repeated state: re-delivered push, stale empty state (item 1, H1)', () => {
    const t = setup();
    t.listen();
    const s2 = state(2, started);
    const s4 = state(4, fillerEvents(3, 2));
    t.conn.receive('gameState', s2);
    t.conn.receive('gameState', s4);
    t.conn.receive('gameState', s2); // older push again
    t.conn.receive('gameState', { ...s2, events: [] }); // older snapshot, no events
    t.conn.receive('gameState', state(3, [])); // stale empty state
    t.conn.receive('gameState', s4); // the same push twice
    expect(types(t.messages)).toEqual(['snapshot', 'batch', 'batch']);
    expect(t.messages[2]).toMatchObject({ type: 'batch', events: [] });
    expectOrdered(t.messages);
    expect(resyncs(t)).toEqual([]);
  });

  it('fetches a gap that shows only in snapshot.seq, and holds what comes meanwhile (item 1, M2)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    // The push with events 3–4 is lost; an empty answer with the newer snapshot arrives first.
    t.conn.receive('gameState', state(4, []));
    expect(types(t.messages)).toEqual(['snapshot']);
    expect(resyncs(t)).toEqual([{ name: 'resync', payload: { lastEventSeq: 2 } }]);
    t.conn.receive('gameState', state(5, fillerEvents(5, 1))); // newer push: waits
    t.conn.requestResync(2); // the director's own gap report: merged into the resync under way
    expect(resyncs(t)).toHaveLength(1);
    t.conn.receive('gameState', state(5, fillerEvents(3, 3))); // the answer: events 3–5
    expect(types(t.messages)).toEqual(['snapshot', 'batch']);
    expect((t.messages[1] as { events: { seq: number }[] }).events.map((e) => e.seq)).toEqual([3, 4, 5]);
    expectOrdered(t.messages);
    expect(t.conn.stats).toMatchObject({ gapsRecovered: 1, gapFallbacks: 0 });
  });

  it('puts swapped pushes back in order', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(4, fillerEvents(4, 1)));
    t.conn.receive('gameState', state(3, fillerEvents(3, 1)));
    t.conn.receive('gameState', state(4, fillerEvents(3, 2))); // the resync answer
    expect(types(t.messages)).toEqual(['snapshot', 'batch', 'batch', 'batch']);
    expect(t.messages.slice(1, 3).map((m) => (m as { events: { seq: number }[] }).events.map((e) => e.seq))).toEqual([[3], [4]]);
    expectOrdered(t.messages);
  });

  it('adopts the snapshot when the missing events never come (gap fallback, no gap reaches the consumer)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.receive('gameState', state(6, fillerEvents(5, 2)));
    t.clock.advance(2000);
    expect(t.messages.at(-1)).toMatchObject({ type: 'snapshot', reason: 'resync' });
    expect(t.messages.at(-1)?.type === 'snapshot' && t.messages.at(-1)).toMatchObject({ snapshot: { seq: 6 } });
    expectOrdered(t.messages);
  });

  it('shows a notification once: by id, not again after a reconnect, never from a base-less snapshot (item 3)', () => {
    const t = setup();
    t.listen();
    const note = (id: number, text: string) => ({ notification: { id, text } });
    t.conn.receive('gameState', state(2, started, note(7, 'Your spell was countered!')));
    t.conn.receive('gameState', state(3, fillerEvents(3, 1), note(8, 'All enemy units were frozen!')));
    t.conn.receive('gameState', state(3, [], note(8, 'All enemy units were frozen!')));
    t.conn.receive('gameState', state(4, fillerEvents(4, 1), note(7, 'Your spell was countered!')));
    t.conn.setLink('reconnecting');
    t.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(4, [], note(8, 'All enemy units were frozen!')) });
    const notices = t.messages.filter((m) => m.type === 'notice');
    expect(notices).toEqual([
      { type: 'notice', message: 'Your spell was countered!' },
      { type: 'notice', message: 'All enemy units were frozen!' },
    ]);

    // A page reload / resume: the new connection adopts the state quietly.
    const r = setup();
    r.listen();
    r.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(4, [], note(9, 'Card X was burned because your hand was full!')) });
    expect(r.messages.filter((m) => m.type === 'notice')).toEqual([]);
  });

  it('names accepted intents on the batch on v2, carries acceptances of undelivered states, and leaves them out on legacy servers (item 5)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.send(play('p1'));
    const id1 = requestIdOfLast(t);
    t.conn.receive('gameState', state(3, fillerEvents(3, 1), { replies: [{ requestId: id1, ok: true }], replyTo: id1 }));
    expect(t.messages.at(-1)).toMatchObject({ type: 'batch', accepted: ['p1'] });
    t.conn.receive('gameState', state(4, fillerEvents(4, 1))); // a state that answers nothing of ours
    expect(t.messages.at(-1)).toMatchObject({ type: 'batch', accepted: [] });

    // The reply comes in a state that is not delivered (a stale copy): named by the next batch.
    t.conn.send(attackHero('a1'));
    const id2 = requestIdOfLast(t);
    t.conn.receive('gameState', state(3, [], { replies: [{ requestId: id2, ok: true }], replyTo: id2 }));
    t.clock.advance(6000); // no timeout: it was answered
    expect(t.messages.filter((m) => m.type === 'rejected')).toEqual([]);
    t.conn.receive('gameState', state(5, fillerEvents(5, 1)));
    expect(t.messages.at(-1)).toMatchObject({ type: 'batch', accepted: ['a1'] });

    // A refusal in an undelivered state still bounces the intent at once, by id.
    t.conn.send(play('p2'));
    const id3 = requestIdOfLast(t);
    t.conn.receive('gameState', state(4, [], { replies: [{ requestId: id3, ok: false, code: 'NOT_ENOUGH_MANA', text: 'Not enough mana.' }] }));
    expect(t.messages.at(-1)).toMatchObject({ type: 'rejected', intentId: 'p2', code: 'NOT_ENOUGH_MANA' });

    const legacy = setup();
    legacy.listen();
    legacy.conn.receive('gameState', state(2, started));
    legacy.conn.send(play('p1'));
    legacy.conn.receive('gameState', state(3, fillerEvents(3, 1)));
    expect(legacy.messages.at(-1)).toMatchObject({ type: 'batch' });
    expect('accepted' in (legacy.messages.at(-1) as object)).toBe(false);
  });

  it('coalesces resync requests: one at a time, none while reconnecting, none right after the reconnect answer (item 6)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(4, started));
    t.conn.requestResync(4);
    t.conn.requestResync(4);
    t.conn.requestResync();
    expect(resyncs(t)).toHaveLength(1);
    t.clock.advance(3001); // unanswered for 3 s: may ask again
    t.conn.requestResync(4);
    expect(resyncs(t)).toHaveLength(2);
    t.conn.receive('gameState', state(4, [])); // answered
    t.conn.requestResync(4); // within 1 s of the answer: nothing new to learn
    expect(resyncs(t)).toHaveLength(2);
    t.clock.advance(1001);
    t.conn.requestResync(4);
    expect(resyncs(t)).toHaveLength(3);
    t.conn.receive('gameState', state(4, []));

    // Reconnect: the session's attemptReconnect is the resync. Requests meanwhile are dropped,
    // and the match layer's request on `connected` adds nothing.
    t.clock.advance(5000);
    t.conn.setLink('reconnecting');
    t.conn.requestResync(4);
    t.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(5, fillerEvents(5, 1)) });
    expect(t.messages.at(-1)).toEqual({ type: 'connection', status: 'connected' });
    t.conn.requestResync(5);
    expect(resyncs(t)).toHaveLength(3);
    // A caller that holds less than delivered is always served from its own seq.
    t.conn.requestResync(2);
    expect(resyncs(t).at(-1)).toEqual({ name: 'resync', payload: { lastEventSeq: 2 } });
  });

  it('goes back to connected on a reconnect answer that is older than what it holds', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(4, started));
    t.conn.setLink('reconnecting');
    t.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(3, []) });
    expect(types(t.messages)).toEqual(['snapshot', 'connection', 'connection']);
    expect(t.messages.at(-1)).toEqual({ type: 'connection', status: 'connected' });
  });

  it('a page reload or a mid-game join snaps without intro (items 2 and 7)', () => {
    const t = setup();
    t.listen();
    const history = [...started, ...fillerEvents(3, 300)];
    t.conn.receive('reconnectedToGame', { gameId: 'game-1', gameState: state(302, history) });
    expect(t.messages[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect', snapshot: { seq: 302 } });
    expect('intro' in t.messages[0]).toBe(false);
    const u = setup();
    u.listen();
    u.conn.receive('gameState', state(302, history)); // a game that turns up mid-way
    expect(u.messages[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
    expect('intro' in u.messages[0]).toBe(false);
  });

  it('emotes: wire names, a request id, and the v2 echo answers them (no timeout)', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    t.conn.send(play('p1'));
    const id = requestIdOfLast(t);
    t.conn.receive('gameState', state(3, fillerEvents(3, 1), { replies: [{ requestId: id, ok: true }] }));
    t.conn.send({ type: 'emote', intentId: 'e1', emote: 'wellPlayed' });
    const sent = t.link.last('emote') as { emote: string; requestId: number };
    expect(sent.emote).toBe('well_played');
    t.conn.receive('emote', { player: 'self', emote: 'well_played', replyTo: sent.requestId });
    t.clock.advance(6000);
    expect(t.messages.filter((m) => m.type === 'rejected')).toEqual([]);
    expect(t.messages.at(-1)).toEqual({ type: 'emote', side: 'self', emote: 'wellPlayed' });
  });

  it('passes v2 combat-log lines as data with camelCased styles', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    const line = {
      message: 'You cast Fireball for 6 damage <img>',
      segments: [
        { text: 'You', style: 'self-name' },
        { text: ' cast ', style: null },
        { text: 'Fireball', style: 'spell-name' },
        { text: ' for 6 damage <img>', style: 'bad style!' },
      ],
    };
    t.conn.receive('gameState', state(3, fillerEvents(3, 1), { combatLogMessages: [line, '<span class="x">legacy html</span>'] }));
    expect(t.messages.at(-1)).toMatchObject({
      type: 'batch',
      combatLog: [
        {
          text: 'You cast Fireball for 6 damage <img>',
          segments: [
            { text: 'You', style: 'selfName' },
            { text: ' cast ', style: null },
            { text: 'Fireball', style: 'spellName' },
            { text: ' for 6 damage <img>', style: null },
          ],
        },
      ],
    });
  });
});
