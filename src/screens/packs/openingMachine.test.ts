import { describe, expect, it } from 'vitest';
import { allRevealed, initialOpeningState, openingReducer, restoreOpeningState, type OpeningEvent, type OpeningState } from './openingMachine';

const run = (s: OpeningState, ...events: OpeningEvent[]) => events.reduce(openingReducer, s);
const fresh = (hasBack = false) => initialOpeningState(3, hasBack);

describe('pack opening machine', () => {
  it('plays the whole sequence: tear → burst → flips → summary', () => {
    let s = run(fresh(), { type: 'tear', amount: 0.4 });
    expect(s).toMatchObject({ phase: 'tearing', tear: 0.4 });
    s = run(s, { type: 'tear', amount: 0 });
    expect(s.phase).toBe('sealed');
    s = run(s, { type: 'open' });
    expect(s).toMatchObject({ phase: 'opening', tear: 1 });
    s = run(s, { type: 'settled' });
    expect(s.phase).toBe('revealing');
    s = run(s, { type: 'flip', index: 1 }, { type: 'flipsDone' });
    expect(s.phase).toBe('revealing'); // not every card shown yet
    s = run(s, { type: 'flip', index: 0 }, { type: 'flip', index: 2 }, { type: 'flipsDone' });
    expect(s).toMatchObject({ phase: 'summary', revealed: [true, true, true], skipped: false });
  });

  it('presents a dropped card back after the cards', () => {
    let s = run(fresh(true), { type: 'open' }, { type: 'settled' }, { type: 'revealAll' }, { type: 'flipsDone' });
    expect(s.phase).toBe('backDrop');
    s = run(s, { type: 'backDone' });
    expect(s).toMatchObject({ phase: 'summary', backRevealed: true });
  });

  it('reveal all flips every card; queued during the burst too', () => {
    const during = run(fresh(), { type: 'open' }, { type: 'revealAll' });
    expect(during.phase).toBe('opening');
    expect(allRevealed(during)).toBe(true);
    const after = run(during, { type: 'settled' }, { type: 'flipsDone' });
    expect(after.phase).toBe('summary');
    // nothing to reveal before the pack is open
    expect(run(fresh(), { type: 'revealAll' })).toEqual(fresh());
  });

  it('skip from every phase lands on the summary with everything shown', () => {
    const phases: OpeningEvent[][] = [
      [],
      [{ type: 'tear', amount: 0.5 }],
      [{ type: 'open' }],
      [{ type: 'open' }, { type: 'settled' }],
      [{ type: 'open' }, { type: 'settled' }, { type: 'flip', index: 2 }],
      [{ type: 'open' }, { type: 'settled' }, { type: 'revealAll' }, { type: 'flipsDone' }],
    ];
    for (const prefix of phases) {
      const before = run(fresh(true), ...prefix);
      const s = run(before, { type: 'skip' });
      expect(s, `after ${before.phase}`).toMatchObject({ phase: 'summary', revealed: [true, true, true], backRevealed: true, skipped: true, tear: 1 });
    }
    const done = run(fresh(), { type: 'skip' });
    expect(run(done, { type: 'skip' })).toBe(done);
  });

  it('ignores out-of-order and invalid events', () => {
    const s = fresh();
    expect(run(s, { type: 'settled' })).toBe(s);
    expect(run(s, { type: 'flip', index: 0 })).toBe(s);
    expect(run(s, { type: 'flipsDone' })).toBe(s);
    expect(run(s, { type: 'backDone' })).toBe(s);
    const open = run(s, { type: 'open' }, { type: 'settled' });
    expect(run(open, { type: 'flip', index: 7 })).toBe(open);
    expect(run(open, { type: 'flip', index: -1 })).toBe(open);
    expect(run(open, { type: 'flip', index: 0.5 })).toBe(open);
    expect(run(open, { type: 'tear', amount: 0.2 })).toBe(open);
    expect(run(open, { type: 'open' })).toBe(open);
    expect(run(fresh(), { type: 'tear', amount: Number.NaN }).tear).toBe(0);
    expect(run(fresh(), { type: 'tear', amount: 3 }).tear).toBe(1);
  });

  it('re-entry: a started opening comes back as its summary, a sealed pack stays sealed', () => {
    expect(restoreOpeningState(run(fresh(), { type: 'tear', amount: 0.7 }))).toMatchObject({ phase: 'sealed', tear: 0 });
    for (const prefix of [[{ type: 'open' }], [{ type: 'open' }, { type: 'settled' }, { type: 'flip', index: 1 }]] as OpeningEvent[][]) {
      expect(restoreOpeningState(run(fresh(true), ...prefix))).toMatchObject({ phase: 'summary', revealed: [true, true, true], backRevealed: true });
    }
    const summary = run(fresh(), { type: 'skip' });
    expect(restoreOpeningState(summary)).toBe(summary);
  });
});
