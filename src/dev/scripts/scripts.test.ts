import { describe, expect, it } from 'vitest';
import { diffSnapshots } from '../../domain/compare';
import { GAME_EVENT_TYPES } from '../../domain/events';
import type { Cue } from '../../match/cues';
import { Director, type BeatInfo, type DesyncInfo } from '../../match/director/Director';
import { DEFAULT_BEAT_RULES } from '../../match/presenters';
import { SCRIPTS } from './index';

/** Beat kinds each showcase must produce (proves the intended presenter handled it). */
const EXPECTED_KINDS: Record<string, string[]> = {
  'basic-combat': ['attack', 'spell', 'heroPower', 'summon.legendary', 'summon.common', 'turnStart', 'trigger'],
  'showcase-spells': ['spell', 'heroPower', 'attack', 'turnStart'],
  'showcase-secrets': ['play.secret', 'secret', 'attack.windup', 'summon.rare'],
  'showcase-control': ['spell', 'turnStart'],
  'showcase-stress': ['spell', 'attack', 'heroPower'],
  'end-draw': ['spell', 'gameOver'],
  'end-fatigue': ['fatigue', 'gameOver'],
};

describe('dev playground scripts', () => {
  it('are discovered', () => {
    expect(SCRIPTS.length).toBeGreaterThan(0);
  });

  it('together show every event type (except unknown) and every game-over reason', () => {
    const types = new Set(SCRIPTS.flatMap((s) => s.batches.flatMap((b) => b.events.map((e) => e.type))));
    expect(GAME_EVENT_TYPES.filter((t) => t !== 'unknown' && !types.has(t))).toEqual([]);
    const reasons = new Set(SCRIPTS.flatMap((s) => s.batches.flatMap((b) => b.events.flatMap((e) => (e.type === 'gameOver' ? [e.reason] : [])))));
    for (const reason of ['heroDefeated', 'surrender', 'disconnect', 'draw'] as const) expect(reasons).toContain(reason);
  });

  for (const script of SCRIPTS) {
    it(`"${script.id}" plays through the real director with the default rules and never desyncs`, () => {
      const desyncs: DesyncInfo[] = [];
      const beats: BeatInfo[] = [];
      const cues: Cue[] = [];
      const director = new Director({
        rules: DEFAULT_BEAT_RULES,
        initial: script.initial,
        onDesync: (d) => desyncs.push(d),
        onBeatStart: (b) => beats.push(b),
        onCue: (c) => cues.push(c),
      });
      for (const batch of script.batches) {
        director.ingest(batch.events, batch.snapshot);
        for (let i = 0; i < 60 * 20 && director.status.busy; i += 1) director.tick(1 / 60);
        expect(director.status.busy).toBe(false);
        expect(diffSnapshots(director.presented, batch.snapshot)).toEqual([]);
      }
      expect(desyncs).toEqual([]);
      // Nothing fell through to the silent fallback except events that have no visual.
      const silent = beats.filter((b) => b.rule === 'none').flatMap((b) => b.events.map((e) => e.type));
      expect(silent).toEqual([]);
      // Cue names follow the vocabulary's dotted naming.
      for (const c of cues) expect(c.name).toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
      // Every effect names one outcome per target (the VFX runtime picks per-target variants).
      for (const c of cues) {
        if (c.name === 'fx.effect' && c.params.targets.length > 0) expect(c.params.outcomes?.length, c.params.effectId).toBe(c.params.targets.length);
      }
      const kinds = new Set(beats.map((b) => b.kind));
      for (const kind of EXPECTED_KINDS[script.id] ?? []) expect(kinds).toContain(kind);
    });
  }
});
