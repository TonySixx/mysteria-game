import { describe, expect, it } from 'vitest';
import type { Unsubscribe } from '../core/emitter';
import { heroRef } from '../domain/entities';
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
import { MatchController } from './MatchController';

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
    (connection as unknown as { emit: (m: unknown) => void }).emit({ type: 'rejected', message: 'Not your turn!' });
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

  it('a pending intent bounces when the server never answers', () => {
    const { connection, controller, advance } = setup();
    controller.input({ type: 'endTurn' });
    expect(connection.sent).toHaveLength(1);
    advance(PENDING_TIMEOUT_MS + 200);
    const state = controller.store.getState();
    expect(state.interaction.mode).toBe('idle');
    expect(state.feedback).toMatchObject({ kind: 'bounce', code: 'TIMEOUT' });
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

  it('hurry and inspect go to the director and the store', () => {
    const { controller } = setup();
    controller.input({ type: 'inspect', target: { kind: 'hand', id: recruit.instanceId } });
    expect(controller.store.getState().inspect).toEqual({ kind: 'hand', id: recruit.instanceId });
    controller.input({ type: 'hurry', on: true });
    expect(controller.director.status.rate).toBeGreaterThanOrEqual(1);
  });
});
