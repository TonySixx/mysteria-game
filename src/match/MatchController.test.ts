import { describe, expect, it } from 'vitest';
import type { Unsubscribe } from '../core/emitter';
import { heroRef, unitRef } from '../domain/entities';
import type { Intent } from '../domain/intents';
import { makeEvent } from '../domain/events';
import { applyEvents, unitFromCard } from '../domain/reducer';
import { createPlayer, createSnapshot, type GameSnapshot } from '../domain/snapshot';
import { devCard, devUnit } from '../dev/scripts/scriptBuilder';
import type { GameConnection, MatchMessage } from '../net/GameConnection';
import { MockGameConnection } from '../net/MockGameConnection';
import { PENDING_TIMEOUT_MS } from './interaction/machine';
import { selectHighlights, selectPlayableCardIds, selectReadyAttackers } from './selectors';
import { SCRIPTS } from '../dev/scripts';
import { MatchController, NO_RESPONSE_NOTICE } from './MatchController';

function fakeTimers() {
  const queue: Array<{ fn: () => void; ms: number }> = [];
  return {
    setTimer: (fn: () => void, ms: number) => {
      queue.push({ fn, ms });
      return queue.length;
    },
    clearTimer: () => undefined,
    flushNext: () => queue.shift()?.fn(),
    get size() {
      return queue.length;
    },
  };
}

describe('MatchController', () => {
  it('plays a scripted match from the mock connection to its final state', () => {
    const script = SCRIPTS[0];
    const timers = fakeTimers();
    let clock = 0;
    const connection = new MockGameConnection(script, { setTimer: timers.setTimer, clearTimer: timers.clearTimer });
    const controller = new MatchController({ connection, now: () => clock, fallbackTicker: false });
    connection.start();
    expect(controller.store.getState().presented.gameId).toBe(script.initial.gameId);

    const cueNames = new Set<string>();
    controller.cues.onAny((name) => cueNames.add(name));
    for (let guard = 0; guard < 500 && (timers.size > 0 || controller.director.status.busy); guard++) {
      timers.flushNext();
      for (let i = 0; i < 120; i++) {
        clock += 1000 / 60;
        controller.tick(1 / 60);
      }
    }
    const last = script.batches[script.batches.length - 1].snapshot;
    const state = controller.store.getState();
    expect(state.presented.seq).toBe(last.seq);
    expect(state.desyncs).toBe(0);
    expect(cueNames.has('unit.attack')).toBe(true);
    controller.dispose();
  });

  it('sends intents from input and bounces them back when rejected', () => {
    const script = SCRIPTS[0];
    const connection = new MockGameConnection(script, { setTimer: () => 0, clearTimer: () => undefined });
    const controller = new MatchController({ connection, now: () => 0, fallbackTicker: false });
    connection.start();
    connection.step(); // first push: our turn starts
    controller.director.skipAll('test');
    expect(controller.store.getState().presented.activeSide).toBe('self');
    controller.input({ type: 'endTurn' });
    expect(connection.sent.map((i) => i.type)).toEqual(['endTurn']);
    expect(controller.store.getState().interaction.mode).toBe('pending');

    // Simulate a server refusal through the connection's listeners.
    const intentId = connection.sent[0].intentId;
    (connection as unknown as { emit: (m: unknown) => void }).emit({ type: 'rejected', message: 'Not your turn!', intentId });
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('idle');
    expect(state.feedback?.kind).toBe('bounce');
    expect(state.notices.at(-1)?.text).toBe('Not your turn!');
  });
});

/** A connection the test drives by hand. */
class TestConnection implements GameConnection {
  readonly sent: Intent[] = [];
  readonly resyncs: number[] = [];
  private listeners = new Set<(m: MatchMessage) => void>();
  subscribe(listener: (m: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  send(intent: Intent): void {
    this.sent.push(intent);
  }
  requestResync(lastSeq: number): void {
    this.resyncs.push(lastSeq);
  }
  close(): void {
    this.listeners.clear();
  }
  emit(m: MatchMessage): void {
    for (const l of [...this.listeners]) l(m);
  }
}

const recruit = devCard('Recruit', 'recruit', { cost: 2, attack: 2, health: 2 });
const knight = devUnit('Knight', 'knight', 3, 3);

function board(): GameSnapshot {
  return createSnapshot({
    gameId: 'ctrl',
    activeSide: 'self',
    players: {
      self: createPlayer('self', { mana: 5, maxMana: 5, hand: [recruit], board: [unitFromCard(knight)] }),
      opponent: createPlayer('opponent', {}),
    },
  });
}

function setup() {
  let now = 0;
  const connection = new TestConnection();
  const controller = new MatchController({ connection, now: () => now, fallbackTicker: false });
  connection.emit({ type: 'snapshot', snapshot: board(), reason: 'join' });
  const advance = (ms: number) => {
    for (let t = 0; t < ms; t += 1000 / 60) {
      now += 1000 / 60;
      controller.tick(1 / 60);
    }
  };
  return { connection, controller, advance, setNow: (ms: number) => (now = ms), get now() { return now; } };
}

describe('MatchController: input against the authoritative state', () => {
  it('glows and validates from the authoritative snapshot while the board still animates', () => {
    const { connection, controller } = setup();
    // The opponent's turn ends and ours starts with a summon still animating: the presented board
    // lags, the authoritative one already allows our moves.
    const events = [makeEvent('turnEnded', 1, { side: 'self' }), makeEvent('turnStarted', 2, { side: 'opponent', turn: 2 })];
    const s = controller.store.getState();
    const after = applyEvents(s.authoritative, events);
    connection.emit({ type: 'batch', events, snapshot: after });
    const state = controller.store.getState();
    expect(state.presented.activeSide).toBe('self');
    expect(state.authoritative.activeSide).toBe('opponent');
    expect(selectPlayableCardIds(state)).toEqual([]);
    expect(selectReadyAttackers(state)).toEqual([]);
  });

  it('selectHighlights follows the interaction and the authoritative board', () => {
    const { controller } = setup();
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    const h = selectHighlights(controller.store.getState());
    expect(h.valid).toEqual([heroRef('opponent')]);
    expect(selectHighlights(controller.store.getState())).toBe(h);
  });

  it('input is accepted or refused by the authoritative snapshot, not the presented one (A5)', () => {
    const { connection, controller } = setup();
    const events = [makeEvent('turnEnded', 1, { side: 'self' }), makeEvent('turnStarted', 2, { side: 'opponent', turn: 2 })];
    connection.emit({ type: 'batch', events, snapshot: applyEvents(controller.store.getState().authoritative, events) });
    expect(controller.store.getState().presented.activeSide).toBe('self');
    controller.input({ type: 'pressHandCard', cardId: recruit.instanceId });
    expect(controller.store.getState().interaction.mode).toBe('idle');
    expect(controller.store.getState().feedback).toMatchObject({ kind: 'blocked', reason: 'notYourTurn' });
  });

  it('a held card is cancelled when a push passes the turn, and its highlights go (M4)', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    expect(selectHighlights(controller.store.getState()).valid).toHaveLength(1);
    const events = [makeEvent('turnEnded', 1, { side: 'self' }), makeEvent('turnStarted', 2, { side: 'opponent', turn: 2 })];
    connection.emit({ type: 'batch', events, snapshot: applyEvents(controller.store.getState().authoritative, events) });
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('idle');
    expect(state.feedback).toMatchObject({ kind: 'blocked', reason: 'notYourTurn' });
    expect(selectHighlights(state).valid).toEqual([]);
    expect(connection.sent).toEqual([]);
  });

  it('a pending intent bounces when the server never answers, with a notice and one resync (M5)', () => {
    const { connection, controller, advance } = setup();
    controller.input({ type: 'endTurn' });
    expect(connection.sent).toHaveLength(1);
    advance(PENDING_TIMEOUT_MS + 200);
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('idle');
    expect(state.feedback).toMatchObject({ kind: 'bounce', code: 'TIMEOUT' });
    expect(state.notices.map((n) => n.text)).toEqual([NO_RESPONSE_NOTICE]);
    advance(PENDING_TIMEOUT_MS + 200);
    expect(connection.resyncs).toEqual([0]);
  });

  it('a queued play whose card left the hand is dropped, not sent (M7)', () => {
    const { connection, controller, advance } = setup();
    const lock = [makeEvent('damage', 1, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: null })];
    connection.emit({ type: 'batch', events: lock, snapshot: applyEvents(controller.store.getState().authoritative, lock) });
    controller.input({ type: 'pressHandCard', cardId: recruit.instanceId });
    controller.input({ type: 'release', overBoard: true, slot: 1, over: null, dragged: true });
    expect(controller.store.getState().interaction).toMatchObject({ mode: 'pending', queued: true });
    const burned = [makeEvent('cardDiscarded', 2, { side: 'self', card: recruit, source: null })];
    connection.emit({ type: 'batch', events: burned, snapshot: applyEvents(controller.store.getState().authoritative, burned) });
    advance(3000);
    expect(connection.sent).toEqual([]);
    expect(controller.store.getState().interaction.mode).toBe('idle');
    expect(controller.store.getState().feedback).toMatchObject({ kind: 'bounce', intent: 'playCard' });
  });

  it('a pending intent resolves only on the push that answers it (M6)', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    controller.input({ type: 'pressHero', side: 'opponent' });
    const attack = connection.sent[0];
    // An unrelated push (a timer effect) does not answer the attack…
    const unrelated = [makeEvent('damage', 1, { target: heroRef('self'), amount: 1, health: 29, lethal: false, source: null })];
    connection.emit({ type: 'batch', events: unrelated, snapshot: applyEvents(controller.store.getState().authoritative, unrelated) });
    expect(controller.store.getState().interaction.mode).toBe('pending');
    // …and an id-less refusal (not correlated by the connection) never bounces it.
    connection.emit({ type: 'rejected', message: 'Something old' });
    expect(controller.store.getState().interaction.mode).toBe('pending');
    // The push carrying its own declaration does.
    const own = [makeEvent('attackDeclared', 2, { attacker: unitRef('self', knight.instanceId), target: heroRef('opponent') })];
    connection.emit({ type: 'batch', events: own, snapshot: applyEvents(controller.store.getState().authoritative, own) });
    expect(controller.store.getState().interaction.mode).toBe('idle');
    expect(attack.type).toBe('attack');
  });

  it('with the server echo (`accepted`), only the named intent resolves', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'endTurn' });
    const { intentId } = connection.sent[0];
    const ended = [makeEvent('turnEnded', 1, { side: 'self' })];
    connection.emit({ type: 'batch', events: ended, snapshot: applyEvents(controller.store.getState().authoritative, ended), accepted: ['other'] } as MatchMessage);
    expect(controller.store.getState().interaction.mode).toBe('pending');
    connection.emit({ type: 'batch', events: [], snapshot: controller.store.getState().authoritative, accepted: [intentId] } as MatchMessage);
    expect(controller.store.getState().interaction.mode).toBe('idle');
  });

  it('a snapshot reset while pending bounces what did not happen (L1)', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'pressHandCard', cardId: recruit.instanceId });
    controller.input({ type: 'release', overBoard: true, slot: 0, over: null, dragged: true });
    connection.emit({ type: 'snapshot', snapshot: board(), reason: 'resync' });
    expect(controller.store.getState().interaction.mode).toBe('idle');
    expect(controller.store.getState().feedback).toMatchObject({ kind: 'bounce', intent: 'playCard', cardId: recruit.instanceId });
  });

  it('highlights show only targets the board already shows, with the server target class (L6)', () => {
    const { connection, controller } = setup();
    const ogre = devUnit('Ogre', 'ogre', 2, 2);
    const summon = [makeEvent('unitSummoned', 1, { side: 'opponent', unit: ogre, position: 0, reason: 'summoned', source: null })];
    const after = applyEvents(controller.store.getState().authoritative, summon);
    connection.emit({ type: 'batch', events: summon, snapshot: after });
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('attack');
    expect(selectHighlights(state)).toMatchObject({ valid: [heroRef('opponent')], targetClass: 'enemyCharacter', tone: 'enemy' });
  });

  it('server combat log lines wait for the board; without them lines are built from events', () => {
    const { connection, controller, advance } = setup();
    const events = [makeEvent('damage', 1, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: null })];
    const combatLog = [{ text: 'You hit for 2', segments: [{ text: 'You', style: 'selfName' }, { text: ' hit for ', style: null }, { text: '2', style: 'damage' }] }];
    connection.emit({ type: 'batch', events, snapshot: applyEvents(controller.store.getState().authoritative, events), combatLog } as MatchMessage);
    expect(controller.store.getState().log).toEqual([]);
    advance(3000);
    expect(controller.store.getState().log).toMatchObject([{ text: 'You hit for 2', segments: combatLog[0].segments }]);

    const legacy = setup();
    legacy.connection.emit({ type: 'batch', events, snapshot: applyEvents(legacy.controller.store.getState().authoritative, events) });
    legacy.advance(3000);
    const [line] = legacy.controller.store.getState().log;
    expect(line.text.length).toBeGreaterThan(0);
    expect(line.segments?.map((x) => x.text).join('')).toBe(line.text);
  });

  it('an action completed during an animation is queued, then sent when the lock lifts', () => {
    const { connection, controller, advance } = setup();
    const events = [makeEvent('damage', 1, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: null })];
    connection.emit({ type: 'batch', events, snapshot: applyEvents(controller.store.getState().authoritative, events) });
    expect(controller.store.getState().status.inputLocked).toBe(true);
    controller.input({ type: 'pressHandCard', cardId: recruit.instanceId });
    controller.input({ type: 'release', overBoard: true, slot: 1, over: null, dragged: true });
    expect(connection.sent).toHaveLength(0);
    expect(controller.store.getState().interaction).toMatchObject({ mode: 'pending', queued: true });
    advance(3000);
    expect(connection.sent.map((i) => i.type)).toEqual(['playCard']);
    expect(controller.store.getState().interaction).toMatchObject({ mode: 'pending', queued: false });
  });

  it('a rejection with a code bounces with that code', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'endTurn' });
    const intentId = connection.sent[0].intentId;
    connection.emit({ type: 'rejected', message: 'Not your turn', intentId, code: 'NOT_YOUR_TURN' } as MatchMessage);
    expect(controller.store.getState().feedback).toMatchObject({ kind: 'bounce', code: 'NOT_YOUR_TURN', intent: 'endTurn' });
  });

  it('reconnect resyncs belong to the session: connected asks for nothing', () => {
    const { connection } = setup();
    connection.emit({ type: 'connection', status: 'connected' });
    expect(connection.resyncs).toEqual([]);
  });

  it('a seq gap asks the connection for the missing events', () => {
    const { connection, controller } = setup();
    const events = [makeEvent('damage', 3, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: null })];
    connection.emit({ type: 'batch', events, snapshot: { ...applyEvents(controller.store.getState().authoritative, events), seq: 3 } });
    expect(connection.resyncs).toEqual([0]);
    expect(controller.store.getState().status.waitingForEvents).toBe(true);
  });

  it('emotes and rewards become cues and store state', () => {
    const { connection, controller } = setup();
    const seen: string[] = [];
    controller.cues.onAny((name) => seen.push(name));
    connection.emit({ type: 'emote', side: 'opponent', emote: 'greetings' } as MatchMessage);
    expect(controller.store.getState().emote).toMatchObject({ side: 'opponent' });
    expect(seen).toContain('emote.show');
  });

  it('a muted opponent produces no chat lines, emotes or cues', () => {
    const { connection, controller } = setup();
    const seen: string[] = [];
    controller.cues.onAny((name) => seen.push(name));
    controller.setOpponentMuted(true);
    connection.emit({ type: 'emote', side: 'opponent', emote: 'wow' } as MatchMessage);
    connection.emit({ type: 'chat', sender: 'Opp', text: 'hi', own: false, timestamp: 1 });
    connection.emit({ type: 'chat', sender: 'Me', text: 'gl', own: true, timestamp: 2 });
    const state = controller.store.getState();
    expect(state.emote).toBeNull();
    expect(state.chat.map((c) => c.text)).toEqual(['gl']);
    expect(seen).not.toContain('emote.show');
    expect(state.opponentMuted).toBe(true);
  });

  it('chat and emotes are sent as intents; a refusal becomes social feedback with its code', () => {
    const { connection, controller } = setup();
    expect(controller.sendChat('   ')).toBeNull();
    const chatId = controller.sendChat('  good game  ');
    const emoteId = controller.sendEmote('wellPlayed');
    expect(connection.sent.map((i) => i.type)).toEqual(['chat', 'emote']);
    expect(connection.sent[0]).toMatchObject({ text: 'good game', intentId: chatId });
    connection.emit({ type: 'rejected', message: 'Slow down', intentId: emoteId, code: 'RATE_LIMITED' } as MatchMessage);
    const state = controller.store.getState();
    expect(state.socialFeedback).toMatchObject({ intent: 'emote', intentId: emoteId, code: 'RATE_LIMITED' });
    expect(state.notices.at(-1)).toMatchObject({ kind: 'rejected', code: 'RATE_LIMITED' });
    expect(state.interaction.mode).toBe('idle');
  });

  it('animation speed scales the clock base, clamped', () => {
    const { controller } = setup();
    controller.setAnimationSpeed(5);
    expect(controller.store.getState().animationSpeed).toBe(2);
    expect(controller.clock.realSecondsUntil(1)).toBeCloseTo(0.5);
    controller.setAnimationSpeed(0.1);
    expect(controller.store.getState().animationSpeed).toBe(0.5);
  });

  it('StrictMode: release + retain keeps the match; a lone release disposes it on the next task', async () => {
    const connection = new TestConnection();
    let closed = 0;
    connection.close = () => (closed += 1);
    const controller = new MatchController({ connection, fallbackTicker: false });
    controller.retain();
    controller.release();
    controller.retain(); // StrictMode remount
    await new Promise((r) => setTimeout(r, 5));
    expect(closed).toBe(0);
    controller.release();
    await new Promise((r) => setTimeout(r, 5));
    expect(closed).toBe(1);
  });

  it('visibility is followed once the match runs (L7)', () => {
    const listeners: Array<(v: boolean) => void> = [];
    const connection = new TestConnection();
    const controller = new MatchController({ connection, fallbackTicker: false, visibility: { subscribe: (l) => (listeners.push(l), () => undefined) } });
    expect(listeners).toHaveLength(0);
    connection.emit({ type: 'snapshot', snapshot: board(), reason: 'join' });
    expect(listeners).toHaveLength(1);
    controller.dispose();
  });

  it('hurry and inspect go to the director and the store', () => {
    const { controller } = setup();
    controller.input({ type: 'inspect', target: { kind: 'hand', id: recruit.instanceId } });
    expect(controller.store.getState().inspect).toEqual({ kind: 'hand', id: recruit.instanceId });
    controller.input({ type: 'hurry', on: true });
    controller.tick(1 / 60);
    expect(controller.director.status.rate).toBe(2.5);
  });
});

describe('MatchController: presentation gate (scene ready)', () => {
  function gated() {
    let now = 0;
    const connection = new TestConnection();
    const controller = new MatchController({ connection, now: () => now, fallbackTicker: false, sceneReady: false });
    const cues: Array<{ name: string; params: unknown }> = [];
    controller.cues.onAny((name, params) => cues.push({ name, params }));
    const advance = (ms: number) => {
      for (let t = 0; t < ms; t += 1000 / 60) {
        now += 1000 / 60;
        controller.tick(1 / 60);
      }
    };
    return { connection, controller, cues, advance };
  }
  const join = (): Extract<MatchMessage, { type: 'snapshot' }> => {
    const s = { ...board(), seq: 2 };
    return { type: 'snapshot', snapshot: s, reason: 'join', intro: [makeEvent('gameStarted', 1, { firstSide: 'self' }), makeEvent('turnStarted', 2, { side: 'self', turn: 1 })] };
  };
  /** Turns passed back and forth: two events per push. */
  const turns = (from: GameSnapshot, count: number): Array<Extract<MatchMessage, { type: 'batch' }>> => {
    const out: Array<Extract<MatchMessage, { type: 'batch' }>> = [];
    let s = from;
    for (let i = 0; i < count; i++) {
      const side = s.activeSide;
      const next = side === 'self' ? 'opponent' : 'self';
      const events = [makeEvent('turnEnded', s.seq + 1, { side }), makeEvent('turnStarted', s.seq + 2, { side: next, turn: i + 2 })];
      s = applyEvents(s, events);
      out.push({ type: 'batch', events, snapshot: s });
    }
    return out;
  };

  it('holds pushes and the clock until the scene is ready, then plays the opening first and in order', () => {
    const { connection, controller, cues, advance } = gated();
    const opening = join();
    const pushes = turns(opening.snapshot, 2);
    connection.emit(opening);
    for (const p of pushes) connection.emit(p);
    advance(3000);
    expect(cues).toEqual([]);
    expect(controller.store.getState().presented.gameId).toBe('pending');

    controller.setSceneReady(true);
    advance(20000);
    const names = cues.map((c) => c.name);
    expect(names[0]).toBe('board.resync');
    expect(names.indexOf('game.start')).toBeGreaterThan(0);
    // The opening (game start + its turn banner) comes before anything of the held pushes.
    const firstEnd = names.indexOf('turn.end');
    expect(firstEnd).toBeGreaterThan(names.indexOf('game.start'));
    expect(cues.filter((c) => c.name === 'turn.start').map((c) => (c.params as { turn: number }).turn)).toEqual([1, 2, 3]);
    const state = controller.store.getState();
    expect(state.presented.seq).toBe(pushes[1].snapshot.seq);
    expect(state.desyncs).toBe(0);
  });

  it('adopts the latest state when more than an intro of events piled up meanwhile', () => {
    const { connection, controller, cues, advance } = gated();
    const opening = join();
    const pushes = turns(opening.snapshot, 15); // 2 + 30 events > 24
    connection.emit(opening);
    for (const p of pushes) connection.emit(p);
    controller.setSceneReady(true);
    // At once on the newest board, with only the last action shown.
    expect(controller.store.getState().presented.seq).toBe(pushes[14].snapshot.seq);
    expect(cues[0]).toEqual({ name: 'board.resync', params: { reason: 'join' } });
    advance(20000);
    expect(cues.filter((c) => c.name === 'turn.start')).toHaveLength(1);
    expect(cues.some((c) => c.name === 'game.start')).toBe(false);
    expect(controller.store.getState().desyncs).toBe(0);
    expect(controller.director.status.busy).toBe(false);
  });

  it('is open by default (tests, playground)', () => {
    const { connection, controller } = setup();
    const pushes = turns(controller.director.authoritative, 1);
    connection.emit(pushes[0]);
    expect(controller.store.getState().authoritative.seq).toBe(pushes[0].snapshot.seq);
  });
});

describe('MatchController: a move in flight when the link dropped (unconfirmed)', () => {
  it('leaves the pending pose calmly, with a connection notice, and is not a refusal', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    controller.input({ type: 'pressHero', side: 'opponent' });
    const attack = connection.sent[0];
    connection.emit({ type: 'rejected', intentId: attack.intentId, reason: 'unconfirmed', message: 'Connection lost — checking your last action.' });
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('idle');
    expect(state.feedback).toMatchObject({ kind: 'unconfirmed', intent: 'attack', attackerId: knight.instanceId });
    expect(state.notices.at(-1)).toMatchObject({ kind: 'connection', reason: 'unconfirmed', text: 'Connection lost — checking your last action.' });
  });

  it('a real refusal still bounces and names its reason on the notice', () => {
    const { connection, controller } = setup();
    controller.input({ type: 'pressUnit', id: knight.instanceId, side: 'self' });
    controller.input({ type: 'pressHero', side: 'opponent' });
    const attack = connection.sent[0];
    connection.emit({ type: 'rejected', intentId: attack.intentId, reason: 'offline', code: 'UNKNOWN', message: 'Not connected to the server. Your action was not sent.' });
    const state = controller.store.getState();
    expect(state.feedback).toMatchObject({ kind: 'bounce', attackerId: knight.instanceId });
    expect(state.notices.at(-1)).toMatchObject({ kind: 'rejected', reason: 'offline' });
  });
});
