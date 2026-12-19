import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Intent } from '../../domain/intents';
import type { MatchMessage } from '../GameConnection';
import { FakeClock, FakeLink } from '../testing/fakes';
import { fillerEvents, wev, wireHandCard, wireState, wireUnit } from '../testing/wire';
import { SocketGameConnection } from './SocketGameConnection';

const CARD = 'card00000001';
const UNIT = 'unit00000001';
const started = [wev(1, 'gameStarted', { firstPlayer: 'self' }), wev(2, 'turnStarted', { player: 'self', turnNumber: 1 })];

function setup(opts: { isAIGame?: boolean | null } = {}) {
  const clock = new FakeClock();
  const link = new FakeLink();
  const onGameOver = vi.fn();
  const conn = new SocketGameConnection({ gameId: 'game-1', isAIGame: opts.isAIGame ?? false, link, timers: clock, onGameOver });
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
  function ready(extra: Record<string, unknown> = {}) {
    const t = setup();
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

  it('bounces intents in flight when the link drops', () => {
    const t = ready();
    t.conn.send(play('p1'));
    t.conn.setLink('reconnecting');
    expect(types(t.messages)).toEqual(['rejected', 'connection']);
    expect(t.messages[0]).toMatchObject({ intentId: 'p1', code: 'UNKNOWN', reason: 'offline' });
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

  it('sends gameEnded once at the end and refuses moves afterwards', () => {
    const t = setup();
    t.listen();
    t.conn.receive('gameState', state(2, started));
    const over = state(3, [wev(3, 'gameOver', { winner: 'self', reason: 'surrender', surrenderedBy: 'opponent' })], { gameOver: true, winner: 0, gameOverReason: 'surrender', surrenderedBy: 'opponent' });
    t.conn.receive('gameState', over);
    t.conn.receive('gameState', over);
    expect(t.link.names().filter((n) => n === 'gameEnded')).toHaveLength(1);
    expect(t.onGameOver).toHaveBeenCalledTimes(1);
    t.conn.send(play('late'));
    expect(t.messages.pop()).toMatchObject({ intentId: 'late', code: 'GAME_OVER', reason: 'gameOver' });
    t.conn.close();
    expect(t.link.names().filter((n) => n === 'gameEnded')).toHaveLength(1);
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
    t.conn.receive('emote', { player: 'opponent', emote: 'wellPlayed' });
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
