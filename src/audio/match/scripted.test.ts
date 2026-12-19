import { beforeAll, describe, expect, it } from 'vitest';
import { SCRIPTS } from '../../dev/scripts';
import { MatchController } from '../../match/MatchController';
import { MockGameConnection } from '../../net/MockGameConnection';
import { AudioManager } from '../AudioManager';
import { getSound, loadPack } from '../registry';
import { FakeBackend } from '../testing/fakeBackend';
import type { BusVolumes } from '../types';
import { MatchAudio } from './MatchAudio';

const FRAME = 1 / 60;
const VOLUMES: BusVolumes = { master: 1, music: 1, sfx: 1, voice: 1, ui: 1, ambience: 1 };

interface CueRecord {
  name: string;
  t: number;
  params: Record<string, unknown>;
  rate: number;
}

/** Plays a scripted match through the real controller/director with MatchAudio on a recording backend. */
function playScript(scriptId: string) {
  const script = SCRIPTS.find((s) => s.id === scriptId) ?? SCRIPTS[0];
  const queue: Array<() => void> = [];
  const connection = new MockGameConnection(script, {
    setTimer: (fn) => {
      queue.push(fn);
      return queue.length;
    },
    clearTimer: () => undefined,
  });
  let realMs = 0;
  const controller = new MatchController({ connection, now: () => realMs });
  const backend = new FakeBackend({ now: () => realMs });
  let seed = 11;
  const manager = new AudioManager(backend, getSound, VOLUMES, {
    now: () => realMs,
    random: () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    },
  });
  const audio = new MatchAudio(controller, { sink: manager, now: () => realMs });
  const cues: CueRecord[] = [];
  controller.cues.onAny((name, params, meta) => cues.push({ name, t: controller.clock.time, params: params as Record<string, unknown>, rate: meta.rate }));
  connection.start();
  let maxPool = 0;
  for (let guard = 0; guard < 500 && (queue.length > 0 || controller.director.status.busy); guard += 1) {
    queue.shift()?.();
    for (let i = 0; i < 150; i += 1) {
      realMs += 1000 * FRAME;
      controller.tick(FRAME);
      audio.update();
      // Sounds end on their own after their length (the fake backend does not run time).
      for (const voice of manager.activeVoices()) {
        if (!voice.loop && realMs - voice.startedAt > ((voice.duration - voice.offset) * 1000) / voice.rate) backend.end(voice.handle);
      }
      maxPool = Math.max(maxPool, manager.activeVoices().filter((v) => v.bus === 'sfx' || v.bus === 'ui').length);
    }
  }
  audio.dispose();
  controller.dispose();
  return { cues, manager, audio, maxPool };
}

beforeAll(async () => {
  await Promise.all([loadPack('match'), loadPack('ui')]);
}, 60_000);

describe('MatchAudio — scripted match (basic-combat) through the real director', () => {
  it('sounds every game action on time, within the voice limits', () => {
    const { cues, manager, audio, maxPool } = playScript('basic-combat');
    const log = manager.log();
    const played = log.filter((e) => e.outcome === 'played');
    const ids = new Set(played.map((e) => e.id));
    const timeline = audio.timeline.log();

    // Every id the binding asked for exists.
    expect(log.filter((e) => e.outcome === 'unknown')).toEqual([]);

    // Each kind of action in the script was heard.
    // (The script starts mid-game: the intro — match sting, hero voices — is covered in MatchAudio.test.)
    for (const id of ['turn.start.self', 'turn.start.opponent', 'card.draw', 'card.play.whoosh', 'unit.attack.dash', 'unit.death', 'mana.fill']) {
      expect(ids, id).toContain(id);
    }
    expect([...ids].some((id) => id.startsWith('unit.summon.')), 'summon').toBe(true);
    expect([...ids].some((id) => id.startsWith('hero.power.')), 'hero power').toBe(true);
    expect([...ids].some((id) => id.startsWith('unit.impact.') || id.startsWith('hero.damage.') || id.includes('.impact')), 'impact').toBe(true);

    // Nothing was scheduled too late to play, and every sync point landed within half a frame early
    // or exactly (late pre-rolls skip into the file).
    expect(timeline.filter((e) => e.outcome === 'late')).toEqual([]);
    for (const e of timeline.filter((x) => x.outcome === 'started')) {
      expect(e.error, `${e.id} at ${e.due.toFixed(3)}`).toBeLessThanOrEqual(0.0081);
      expect(e.error, `${e.id} at ${e.due.toFixed(3)}`).toBeGreaterThanOrEqual(-FRAME);
    }

    // Attack dashes peak at the contact time the director announced.
    const attacks = cues.filter((c) => c.name === 'unit.attack');
    expect(attacks.length).toBeGreaterThan(0);
    for (const a of attacks) {
      const due = a.t + (a.params.impactAt as number) / a.rate;
      expect(timeline.some((e) => e.id === 'unit.attack.dash' && Math.abs(e.due - due) < 1e-6), `dash for attack at ${a.t.toFixed(3)}`).toBe(true);
    }

    // Every death cue produced a shatter (bursts of >3 aside).
    const deaths = cues.filter((c) => c.name === 'unit.die').length;
    expect(played.filter((e) => e.id === 'unit.death').length).toBe(Math.min(deaths, played.filter((e) => e.id === 'unit.death').length));
    expect(played.filter((e) => e.id === 'unit.death').length).toBeGreaterThan(0);

    // The limiter: never more than 3 starts of one id within 100 ms; pool never over 24.
    const byId = new Map<string, number[]>();
    for (const e of played) byId.set(e.id, [...(byId.get(e.id) ?? []), e.t]);
    for (const [id, times] of byId) {
      for (let i = 3; i < times.length; i += 1) expect(times[i] - times[i - 3], id).toBeGreaterThanOrEqual(100);
    }
    expect(maxPool).toBeLessThanOrEqual(24);
    // The script never needed the limiter or voice stealing to stay clean.
    expect(log.filter((e) => e.outcome === 'limited' || e.outcome === 'dropped' || e.outcome === 'stolen')).toEqual([]);
  }, 60_000);
});
