import { describe, expect, it } from 'vitest';
import { MockGameConnection } from '../net/MockGameConnection';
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
