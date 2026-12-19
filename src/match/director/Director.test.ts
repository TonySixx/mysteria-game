import { describe, expect, it } from 'vitest';
import { heroRef, unitRef } from '../../domain/entities';
import { makeEvent, type GameEvent } from '../../domain/events';
import { applyEvents } from '../../domain/reducer';
import { createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import { withBoard, devUnit } from '../../dev/scripts/scriptBuilder';
import type { Cue, CueMeta } from '../cues';
import { DEFAULT_BEAT_RULES } from '../presenters';
import { Director, type DesyncInfo } from './Director';
import type { BeatRule } from './planner';

const timing = () => ({ impactAt: 0.5, duration: 1, hold: 0.75 });

/** One event per beat, each beat 1 s long with its commit at 0.5 s and hold until 1 s. */
const fixedRule: BeatRule = {
  id: 'fixed',
  match: () => 1,
  build: (events) => ({
    kind: 'fixed',
    duration: 1,
    hold: 1,
    commitAt: 0.5,
    cues: [{ at: 0.25, cue: { name: 'board.resync', params: { reason: `seq${events[0].seq}` } } }],
  }),
};

function heroDamage(seq: number, health: number): GameEvent {
  return makeEvent('damage', seq, { target: heroRef('opponent'), amount: 1, health, lethal: false, source: null });
}

function setup(rules: readonly BeatRule[] = [fixedRule], initial: GameSnapshot = createSnapshot()) {
  const cues: Array<{ cue: Cue; meta: CueMeta }> = [];
  const presented: GameSnapshot[] = [];
  const desyncs: DesyncInfo[] = [];
  let now = 0;
  const director = new Director({
    rules,
    initial,
    effectTiming: timing,
    onCue: (cue, meta) => cues.push({ cue, meta }),
    onPresented: (s) => presented.push(s),
    onDesync: (d) => desyncs.push(d),
    now: () => now,
  });
  const run = (seconds: number, step = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-9; t += step) director.tick(step);
  };
  return { director, cues, presented, desyncs, run, setNow: (ms: number) => (now = ms) };
}

describe('Director', () => {
  it('commits events in order at their commit time and ends on the authoritative snapshot', () => {
    const { director, run } = setup();
    const events = [heroDamage(1, 29), heroDamage(2, 28), heroDamage(3, 27)];
    const authoritative = applyEvents(createSnapshot(), events);
    director.ingest(events, authoritative);

    expect(director.presented.players.opponent.hero.health).toBe(30);
    run(0.4);
    expect(director.presented.players.opponent.hero.health).toBe(30);
    run(0.2); // t = 0.6 → first commit (0.5)
    expect(director.presented.players.opponent.hero.health).toBe(29);
    run(1.0); // t = 1.6 → second beat committed at 1.5
    expect(director.presented.players.opponent.hero.health).toBe(28);
    run(2);
    expect(director.presented).toBe(authoritative);
    expect(director.status.busy).toBe(false);
  });

  it('emits cues at their time with the beat id and never before the previous beat holds', () => {
    const { director, cues, run } = setup();
    const events = [heroDamage(1, 29), heroDamage(2, 28)];
    director.ingest(events, applyEvents(createSnapshot(), events));
    run(0.3);
    expect(cues.map((c) => c.cue.name)).toEqual(['board.resync']);
    run(0.9); // 1.2 s: second beat started at 1.0, its cue at 1.25 not yet
    expect(cues).toHaveLength(1);
    run(0.1);
    expect(cues).toHaveLength(2);
    expect(cues[0].meta.beatId).not.toBe(cues[1].meta.beatId);
  });

  it('locks input while a blocking beat holds and unlocks when idle', () => {
    const { director, run } = setup();
    director.ingest([heroDamage(1, 29)], applyEvents(createSnapshot(), [heroDamage(1, 29)]));
    expect(director.status.inputLocked).toBe(true);
    run(0.5);
    expect(director.status.inputLocked).toBe(true);
    run(0.6);
    expect(director.status.inputLocked).toBe(false);
  });

  it('speeds up when many actions are waiting', () => {
    // 30 actions (root events), one one-second beat each.
    const many = Array.from({ length: 30 }, (_, i) => makeEvent('turnEnded', i + 1, { side: i % 2 === 0 ? 'self' : 'opponent' }));
    const fast = setup();
    fast.director.ingest(many, applyEvents(createSnapshot(), many));
    expect(fast.director.status.rate).toBe(2.5);
    fast.run(12); // at 1× only 12 would be done by now
    expect(fast.director.presented.seq).toBeGreaterThan(14);
  });

  it('one long chain (a single action) never speeds itself up (review L4)', () => {
    const chain = Array.from({ length: 30 }, (_, i) => heroDamage(i + 1, 29 - i));
    const { director } = setup();
    director.ingest(chain, applyEvents(createSnapshot(), chain));
    expect(director.status.rate).toBe(1);
  });

  it('hurry plays at 2.5×', () => {
    const { director } = setup();
    director.ingest([heroDamage(1, 29)], applyEvents(createSnapshot(), [heroDamage(1, 29)]));
    director.setHurry(true);
    director.tick(1 / 60);
    expect(director.status.rate).toBe(2.5);
  });

  it('skips straight to the latest state when the backlog is huge', () => {
    const { director, cues } = setup();
    const many = Array.from({ length: 100 }, (_, i) => heroDamage(i + 1, 30 - i - 1));
    const authoritative = applyEvents(createSnapshot(), many);
    director.ingest(many, authoritative);
    expect(director.presented).toBe(authoritative);
    expect(director.status.busy).toBe(false);
    expect(cues.at(-1)?.cue).toEqual({ name: 'board.resync', params: { reason: 'backlog' } });
  });

  it('skipAll applies everything without cues and resyncs', () => {
    const { director, cues } = setup();
    const events = [heroDamage(1, 29), heroDamage(2, 28)];
    const authoritative = applyEvents(createSnapshot(), events);
    director.ingest(events, authoritative);
    director.tick(0.1);
    director.skipAll('test');
    expect(director.presented).toBe(authoritative);
    expect(cues.map((c) => c.cue.name)).toEqual(['board.resync']);
  });

  it('skipAll reports a mismatch too (review M7)', () => {
    const { director, desyncs } = setup();
    const lying = applyEvents(createSnapshot(), [heroDamage(1, 25)]);
    director.ingest([heroDamage(1, 29)], lying);
    director.skipAll('test');
    expect(desyncs.map((d) => d.reason)).toEqual(['mismatch']);
    expect(director.presented).toBe(lying);
  });

  it('reports a mismatch and snaps to the server when the replay disagrees', () => {
    const { director, desyncs, run } = setup();
    const events = [heroDamage(1, 29)];
    const lying = applyEvents(createSnapshot(), [heroDamage(1, 25)]);
    director.ingest(events, lying);
    run(1.2);
    expect(desyncs).toHaveLength(1);
    expect(desyncs[0].reason).toBe('mismatch');
    expect(director.presented.players.opponent.hero.health).toBe(25);
  });

  it('ignores duplicate events, asks for missing ones and plays on when they arrive (B2)', () => {
    const gaps: number[] = [];
    const cues: Cue[] = [];
    const director = new Director({ rules: [fixedRule], initial: createSnapshot(), onGap: (seq) => gaps.push(seq), onCue: (c) => cues.push(c) });
    const run = (seconds: number) => {
      for (let t = 0; t < seconds - 1e-9; t += 1 / 60) director.tick(1 / 60);
    };
    const first = [heroDamage(1, 29)];
    const s1 = applyEvents(createSnapshot(), first);
    director.ingest(first, s1);
    director.ingest(first, s1); // duplicate push (reconnect overlap)
    run(1.2);
    expect(director.presented.players.opponent.hero.health).toBe(29);

    const s3 = applyEvents(s1, [heroDamage(2, 28), heroDamage(3, 27)]);
    director.ingest([heroDamage(3, 27)], s3); // seq 2 missing
    expect(gaps).toEqual([1]);
    expect(director.status.waitingForEvents).toBe(true);
    expect(director.status.inputLocked).toBe(true);
    // The resync answer brings 2 and 3 again (overlap is fine).
    director.ingest([heroDamage(2, 28), heroDamage(3, 27)], s3);
    expect(director.status.waitingForEvents).toBe(false);
    run(2.5);
    expect(director.presented).toBe(s3);
    expect(cues.filter((c) => c.name === 'board.resync' && c.params.reason.startsWith('seq'))).toHaveLength(3);
  });

  it('snaps to the newest state when missing events never come', () => {
    const { director, desyncs, setNow } = setup();
    const s3 = applyEvents(createSnapshot(), [heroDamage(1, 29), heroDamage(2, 28), heroDamage(3, 27)]);
    setNow(0);
    director.ingest([heroDamage(3, 27)], s3);
    expect(director.presented.players.opponent.hero.health).toBe(30);
    setNow(5000);
    director.tick(0.016);
    expect(desyncs[0]?.reason).toBe('gap');
    expect(director.presented).toBe(s3);
    expect(director.status.busy).toBe(false);
  });

  it('catches up after the tab was hidden for a while', () => {
    const { director, setNow } = setup();
    const events = [heroDamage(1, 29), heroDamage(2, 28)];
    const authoritative = applyEvents(createSnapshot(), events);
    setNow(1000);
    director.setVisible(false);
    director.ingest(events, authoritative);
    setNow(5000);
    director.setVisible(true);
    expect(director.presented).toBe(authoritative);
  });

  it('reset jumps to a snapshot and clears the queue', () => {
    const { director } = setup();
    director.ingest([heroDamage(1, 29)], applyEvents(createSnapshot(), [heroDamage(1, 29)]));
    const fresh = createSnapshot({ seq: 40, turn: 12 });
    director.reset(fresh);
    expect(director.presented).toBe(fresh);
    expect(director.status.busy).toBe(false);
  });

  it('plays an attack as one beat with the default rules: lunge first, both hits at impact', () => {
    const a = devUnit('Attacker', 'fireDragon', 3, 5);
    const d = devUnit('Defender', 'earthGolem', 2, 4);
    const initial = withBoard(withBoard(createSnapshot(), 'self', [a]), 'opponent', [d]);
    const { director, cues, run } = setup(DEFAULT_BEAT_RULES, initial);
    const attacker = unitRef('self', a.instanceId);
    const defender = unitRef('opponent', d.instanceId);
    const events: GameEvent[] = [
      makeEvent('attackDeclared', 1, { attacker, target: defender }),
      makeEvent('damage', 2, { target: defender, amount: 3, health: 1, lethal: false, source: attacker }),
      makeEvent('damage', 3, { target: attacker, amount: 2, health: 3, lethal: false, source: defender }),
    ];
    director.ingest(events, applyEvents(initial, events));
    run(0.2);
    expect(cues.map((c) => c.cue.name)).toEqual(['unit.attack']);
    expect(director.presented.players.opponent.board[0].health).toBe(4);
    run(0.4);
    const names = cues.map((c) => c.cue.name);
    expect(names.filter((n) => n === 'number.float')).toHaveLength(2);
    expect(director.presented.players.opponent.board[0].health).toBe(1);
    expect(director.presented.players.self.board[0].health).toBe(3);
    expect(new Set(cues.map((c) => c.meta.beatId)).size).toBe(1);
  });

  describe('stale and missing pushes (review H1, M2)', () => {
    const e1 = heroDamage(1, 29);
    const e2 = heroDamage(2, 28);
    const s1 = applyEvents(createSnapshot(), [e1]);
    const s2 = applyEvents(s1, [e2]);

    it('an older empty batch never moves the board back', () => {
      const { director, desyncs, presented, run } = setup();
      director.ingest([e1, e2], s2);
      run(3);
      director.ingest([], s1);
      run(1);
      expect(director.authoritative).toBe(s2);
      expect(director.presented).toBe(s2);
      expect(presented.every((p, i) => i === 0 || p.seq >= presented[i - 1].seq)).toBe(true);
      // The next push follows on as normal.
      const e3 = heroDamage(3, 27);
      director.ingest([e3], applyEvents(s2, [e3]));
      run(2);
      expect(director.presented.players.opponent.hero.health).toBe(27);
      expect(desyncs).toEqual([]);
    });

    it('a re-delivered older push is ignored, also mid-beat', () => {
      const { director, desyncs, run } = setup();
      director.ingest([e1], s1);
      director.ingest([e2], s2);
      run(0.6);
      director.ingest([e1], s1);
      run(3);
      expect(director.presented).toBe(s2);
      expect(desyncs).toEqual([]);
    });

    it('an equal seq is the same state: the later copy (fresh hints) wins', () => {
      const { director, run } = setup();
      director.ingest([e1], s1);
      run(2);
      const hinted = { ...s1, hints: { playable: {} } };
      director.ingest([], hinted);
      expect(director.authoritative).toBe(hinted);
    });

    it('a lost push followed by an empty batch is a gap: resync asked, the board waits', () => {
      const gaps: number[] = [];
      const desyncs: DesyncInfo[] = [];
      const director = new Director({ rules: [fixedRule], initial: createSnapshot(), onGap: (seq) => gaps.push(seq), onDesync: (d) => desyncs.push(d), now: () => 0 });
      director.ingest([e1], s1);
      for (let i = 0; i < 120; i += 1) director.tick(1 / 60);
      director.ingest([], s2); // the push with e2 was lost
      expect(gaps).toEqual([1]);
      expect(director.status.waitingForEvents).toBe(true);
      expect(director.presented.players.opponent.hero.health).toBe(29);
      director.ingest([e2], s2); // the resync answer
      for (let i = 0; i < 120; i += 1) director.tick(1 / 60);
      expect(director.presented).toBe(s2);
      expect(desyncs).toEqual([]);
    });

    it('when the missing events never come, it adopts the snapshot after the timeout', () => {
      const { director, desyncs, setNow } = setup();
      director.ingest([], s2);
      setNow(5000);
      director.tick(0.016);
      expect(desyncs.map((d) => d.reason)).toEqual(['gap']);
      expect(director.presented).toBe(s2);
    });
  });

  describe('robustness (review L2, L3, L8)', () => {
    it('a malformed effect timing does not stall the timeline', () => {
      const director = new Director({ rules: DEFAULT_BEAT_RULES, initial: createSnapshot(), effects: { timing: () => ({ impactAt: Number.NaN, duration: undefined as unknown as number, hold: 0.5 }) } });
      const events = [makeEvent('damage', 1, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: heroRef('self') })];
      director.ingest(events, applyEvents(createSnapshot(), events));
      for (let i = 0; i < 300 && director.status.busy; i += 1) director.tick(1 / 60);
      expect(director.status.busy).toBe(false);
      expect(director.status.inputLocked).toBe(false);
    });

    it('a NaN frame time is no time', () => {
      const { director } = setup();
      director.ingest([heroDamage(1, 29)], applyEvents(createSnapshot(), [heroDamage(1, 29)]));
      director.tick(Number.NaN);
      expect(director.presented.players.opponent.hero.health).toBe(30);
      expect(director.status.busy).toBe(true);
    });

    it('a long join intro is cut to its last action', () => {
      const { director, cues } = setup();
      const intro = Array.from({ length: 300 }, (_, i) => (i % 10 === 0 ? makeEvent('turnEnded', i + 1, { side: 'self' }) : heroDamage(i + 1, 29)));
      director.reset(createSnapshot({ seq: 300 }), 'join', intro);
      expect(director.status.queued).toBeLessThanOrEqual(10);
      for (let i = 0; i < 2000 && director.status.busy; i += 1) director.tick(1 / 60);
      expect(cues.length).toBeLessThan(20);
    });
  });

  describe('cue anchoring (review M3, L5)', () => {
    const a = devUnit('Attacker', 'fireDragon', 3, 2);
    const d = devUnit('Defender', 'earthGolem', 2, 4);
    const initial = withBoard(withBoard(createSnapshot(), 'self', [a]), 'opponent', [d]);
    const attacker = unitRef('self', a.instanceId);
    const defender = unitRef('opponent', d.instanceId);

    it('a held wind-up whose hits never come is settled when the next action starts', () => {
      const { director, cues, run } = setup(DEFAULT_BEAT_RULES, initial);
      const events: GameEvent[] = [makeEvent('attackDeclared', 1, { attacker, target: defender }), makeEvent('turnEnded', 2, { side: 'self' })];
      director.ingest(events, applyEvents(initial, events));
      run(4);
      const names = cues.map((c) => c.cue.name);
      expect(names).toContain('unit.attackWindup');
      const cancel = cues.find((c) => c.cue.name === 'unit.attackCancel');
      expect(cancel?.cue.params).toEqual({ attacker, reason: 'interrupted' });
      expect(names.indexOf('unit.attackCancel')).toBeGreaterThan(names.indexOf('unit.attackWindup'));
    });

    it('cues naming a unit that already left the board carry its last slot', () => {
      const { director, cues, run } = setup(DEFAULT_BEAT_RULES, initial);
      const events: GameEvent[] = [
        makeEvent('attackDeclared', 1, { attacker, target: defender }),
        makeEvent('damage', 2, { target: defender, amount: 3, health: 1, lethal: false, source: attacker }),
        makeEvent('damage', 3, { target: attacker, amount: 2, health: 0, lethal: true, source: defender }),
        makeEvent('unitDied', 4, { unit: attacker, card: a, cause: 'damage' }),
        makeEvent('triggered', 5, { source: attacker, trigger: 'deathrattle', name: 'Attacker' }),
        makeEvent('damage', 6, { target: heroRef('opponent'), amount: 1, health: 29, lethal: false, source: attacker }),
      ];
      director.ingest(events, applyEvents(initial, events));
      run(5);
      const absent = cues.filter((c) => JSON.stringify(c.cue.params).includes(a.instanceId) && c.meta.ghosts);
      expect(absent.length).toBeGreaterThan(0);
      for (const c of absent) expect(c.meta.ghosts?.[a.instanceId]).toEqual({ side: 'self', index: 0, count: 1 });
      // Units still on the board are never listed.
      expect(cues.some((c) => c.meta.ghosts?.[d.instanceId])).toBe(false);
    });
  });
});
