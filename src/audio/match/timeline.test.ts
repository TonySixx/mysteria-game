import { describe, expect, it } from 'vitest';
import { GameClock } from '../../core/clock';
import { AudioTimeline, LATE_TOLERANCE, type TimelineSink } from './timeline';

const FRAME = 1 / 60;

function sinkWith(syncs: Record<string, number>) {
  const plays: Array<{ id: string; at: number; offset: number; variant?: number; fadeInMs?: number }> = [];
  let clock: GameClock | null = null;
  const sink: TimelineSink = {
    play: (id, opts) => {
      plays.push({ id, at: clock?.time ?? 0, offset: opts?.offset ?? 0, variant: opts?.variant, fadeInMs: opts?.fadeInMs });
      return plays.length;
    },
    pickVariant: () => 0,
    syncOf: (id) => syncs[id] ?? 0,
  };
  return { sink, plays, attach: (c: GameClock) => (clock = c) };
}

function run(clock: GameClock, timeline: AudioTimeline, seconds: number) {
  for (let t = 0; t < seconds; t += FRAME) {
    clock.advance(FRAME);
    timeline.update();
  }
}

describe('AudioTimeline', () => {
  it('pre-rolls a sound by its sync point so the transient lands on the due time', () => {
    const clock = new GameClock();
    const { sink, plays, attach } = sinkWith({ shatter: 0.27 });
    attach(clock);
    const timeline = new AudioTimeline(clock, sink);
    timeline.schedule({ id: 'shatter', at: 1, align: 'sync' });
    run(clock, timeline, 1.5);
    expect(plays).toHaveLength(1);
    // Started ≈ 0.27 s before the due time (within one frame), sync lands on time.
    expect(plays[0].at).toBeGreaterThan(1 - 0.27 - FRAME);
    expect(plays[0].at).toBeLessThanOrEqual(1 - 0.27 + FRAME);
    const entry = timeline.log()[0];
    expect(entry.outcome).toBe('started');
    expect(Math.abs(entry.error)).toBeLessThanOrEqual(0.0081);
  });

  it('skips into the file when the pre-roll is already partly over (sync still on time)', () => {
    const clock = new GameClock();
    const { sink, plays, attach } = sinkWith({ legendary: 0.811 });
    attach(clock);
    const timeline = new AudioTimeline(clock, sink);
    timeline.schedule({ id: 'legendary', at: 0.42, align: 'sync' });
    timeline.update();
    expect(plays).toHaveLength(1);
    expect(plays[0].offset).toBeCloseTo(0.811 - 0.42, 5);
    expect(plays[0].fadeInMs).toBeGreaterThan(0);
    expect(timeline.log()[0].error).toBe(0);
  });

  it('accounts for the playback rate of the sound', () => {
    const clock = new GameClock();
    const { sink, plays, attach } = sinkWith({ hit: 0.4 });
    attach(clock);
    const timeline = new AudioTimeline(clock, sink);
    timeline.schedule({ id: 'hit', at: 1, align: 'sync', opts: { rate: 2 } });
    run(clock, timeline, 1.2);
    expect(plays[0].at).toBeCloseTo(0.8, 1);
  });

  it('stretches with slow motion: due times are game time, pre-roll is real time', () => {
    const clock = new GameClock();
    const { sink, plays, attach } = sinkWith({ hit: 0.3 });
    attach(clock);
    const timeline = new AudioTimeline(clock, sink);
    clock.slowMotion(2000, 0.35);
    timeline.schedule({ id: 'hit', at: 0.35, align: 'sync' });
    // 0.35 game seconds at 0.35× = 1 real second; the 0.3 s pre-roll starts at real ≈ 0.7 s,
    // i.e. game time ≈ 0.245.
    let realStart = -1;
    for (let real = 0; real < 1.5 && plays.length === 0; real += FRAME) {
      clock.advance(FRAME);
      timeline.update();
      if (plays.length > 0) realStart = real + FRAME;
    }
    expect(realStart).toBeGreaterThan(0.7 - 2 * FRAME);
    expect(realStart).toBeLessThan(0.7 + 2 * FRAME);
    expect(plays[0].at).toBeCloseTo(0.245, 1);
  });

  it('uses the clock’s own realSecondsUntil when it has one (hit-stop aware)', () => {
    const clock = { time: 0, scale: 0.02, realSecondsUntil: (t: number) => t - 0 + 0.05 };
    const { sink, plays } = sinkWith({});
    const timeline = new AudioTimeline(clock, sink);
    expect(timeline.realUntil(0.1)).toBeCloseTo(0.15);
    timeline.schedule({ id: 'x', at: 0 });
    timeline.update();
    expect(plays).toHaveLength(1);
  });

  it('plays slightly late sounds immediately but drops sounds whose moment has passed', () => {
    const clock = new GameClock();
    const { sink, plays } = sinkWith({});
    const timeline = new AudioTimeline(clock, sink);
    clock.advance(0.05);
    timeline.schedule({ id: 'lateButOk', at: 0.05 - LATE_TOLERANCE / 2 });
    timeline.schedule({ id: 'tooLate', at: 0.05 - LATE_TOLERANCE * 2 });
    timeline.update();
    expect(plays.map((p) => p.id)).toEqual(['lateButOk']);
    expect(timeline.log().find((e) => e.id === 'tooLate')?.outcome).toBe('late');
  });

  it('starts items in due order and cancels by tag', () => {
    const clock = new GameClock();
    const { sink, plays } = sinkWith({});
    const timeline = new AudioTimeline(clock, sink);
    timeline.schedule({ id: 'b', at: 0.2 });
    timeline.schedule({ id: 'a', at: 0.1 });
    timeline.schedule({ id: 'travel', at: 0.15, tag: 'travel' });
    expect(timeline.cancel('travel')).toBe(1);
    clock.advance(0.1);
    clock.advance(0.1);
    timeline.update();
    expect(plays.map((p) => p.id)).toEqual(['a', 'b']);
    expect(timeline.size).toBe(0);
  });
});
