import { describe, expect, it } from 'vitest';
import { diffSnapshots } from '../../domain/compare';
import { Director, type DesyncInfo } from '../../match/director/Director';
import { DEFAULT_BEAT_RULES } from '../../match/presenters';
import { SCRIPTS } from './index';

describe('dev playground scripts', () => {
  it('are discovered', () => {
    expect(SCRIPTS.length).toBeGreaterThan(0);
  });

  for (const script of SCRIPTS) {
    it(`"${script.id}" plays through the real director with the default rules and never desyncs`, () => {
      const desyncs: DesyncInfo[] = [];
      const kinds = new Set<string>();
      const director = new Director({
        rules: DEFAULT_BEAT_RULES,
        initial: script.initial,
        onDesync: (d) => desyncs.push(d),
        onBeatStart: (b) => kinds.add(b.kind),
      });
      for (const batch of script.batches) {
        director.ingest(batch.events, batch.snapshot);
        for (let i = 0; i < 60 * 10 && director.status.busy; i += 1) director.tick(1 / 60);
        expect(director.status.busy).toBe(false);
        expect(diffSnapshots(director.presented, batch.snapshot)).toEqual([]);
      }
      expect(desyncs).toEqual([]);
      if (script.id === 'basic-combat') {
        for (const kind of ['attack', 'spell', 'heroPower', 'playCard', 'summon', 'deaths', 'draw', 'turnStart']) expect(kinds).toContain(kind);
      }
    });
  }
});
