import { describe, expect, it } from 'vitest';
import { AudioManager } from './AudioManager';
import { FakeBackend, type FakeBackendOptions } from './testing/fakeBackend';
import type { BusVolumes, SoundDef } from './types';

const v = (name: string, sync = 0, duration = 1) => ({ src: [`${name}.ogg`, `${name}.mp3`], duration, sync });

const DEFS: Record<string, SoundDef> = {
  hit: { id: 'hit', pack: 'match', bus: 'sfx', priority: 80, variants: [v('hit1'), v('hit2'), v('hit3')], pitchJitter: 0.03, volumeJitterDb: 1 },
  two: { id: 'two', pack: 'match', bus: 'sfx', priority: 50, variants: [v('twoA'), v('twoB')] },
  hover: { id: 'hover', pack: 'ui', bus: 'ui', priority: 10, variants: [v('hover')], cooldownMs: 45, maxInstances: 2 },
  low: { id: 'low', pack: 'match', bus: 'sfx', priority: 10, variants: [v('low')], maxInstances: 99, limit: { count: 99, windowMs: 100 } },
  high: { id: 'high', pack: 'match', bus: 'sfx', priority: 90, variants: [v('high')], maxInstances: 99, limit: { count: 99, windowMs: 100 } },
  sting: { id: 'sting', pack: 'match', bus: 'sfx', priority: 100, variants: [v('sting')], duck: { music: 0.25, ambience: 0.5 } },
  menuMusic: { id: 'menuMusic', pack: 'music', bus: 'music', loop: true, stream: true, variants: [v('menuMusic', 0, 240)] },
  matchMusic: { id: 'matchMusic', pack: 'music', bus: 'music', loop: true, stream: true, variants: [v('matchMusic', 0, 236)] },
  bed: { id: 'bed', pack: 'match', bus: 'ambience', loop: true, onDemand: true, volume: 0.6, variants: [v('bed', 0, 40)] },
  shatter: { id: 'shatter', pack: 'match', bus: 'sfx', variants: [v('s1', 0.25), v('s2', 0.27)] },
};

const VOLUMES: BusVolumes = { master: 1, music: 0.5, sfx: 1, voice: 1, ui: 1, ambience: 1 };

function setup(opts: FakeBackendOptions & { maxVoices?: number; rolls?: number[] } = {}) {
  let t = 0;
  const rolls = opts.rolls ? [...opts.rolls] : null;
  let seed = 7;
  const random = () => {
    if (rolls && rolls.length > 0) return rolls.shift() ?? 0;
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const backend = new FakeBackend({ ...opts, now: () => t });
  const manager = new AudioManager(backend, (id) => DEFS[id], VOLUMES, { now: () => t, random, maxVoices: opts.maxVoices });
  return {
    backend,
    manager,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('AudioManager — variation', () => {
  it('never plays the same variant twice in a row', () => {
    const { backend, manager, advance } = setup();
    let previous = '';
    for (let i = 0; i < 60; i += 1) {
      advance(200);
      const handle = manager.play('hit');
      expect(handle).not.toBeNull();
      const key = backend.plays[backend.plays.length - 1].key;
      expect(key).not.toBe(previous);
      previous = key;
    }
    expect(new Set(backend.plays.map((p) => p.key)).size).toBe(3);
  });

  it('alternates a two-variant group', () => {
    const { backend, manager, advance } = setup();
    for (let i = 0; i < 6; i += 1) {
      advance(200);
      manager.play('two');
    }
    const keys = backend.plays.map((p) => p.key);
    for (let i = 1; i < keys.length; i += 1) expect(keys[i]).not.toBe(keys[i - 1]);
  });

  it('jitters rate by at most ±3 % and gain by at most ±1 dB', () => {
    const { backend, manager, advance } = setup();
    for (let i = 0; i < 100; i += 1) {
      advance(200);
      manager.play('hit');
    }
    for (const p of backend.plays) {
      expect(p.rate).toBeGreaterThanOrEqual(0.97 - 1e-9);
      expect(p.rate).toBeLessThanOrEqual(1.03 + 1e-9);
      expect(p.volume).toBeLessThanOrEqual(1);
      expect(p.volume).toBeGreaterThanOrEqual(10 ** (-1 / 20) - 1e-9);
    }
    const rates = backend.plays.map((p) => p.rate);
    expect(Math.max(...rates) - Math.min(...rates)).toBeGreaterThan(0.02);
  });

  it('a fixed rate disables pitch jitter (mana crystals rising)', () => {
    const { backend, manager } = setup();
    manager.play('hit', { rate: 1.12 });
    expect(backend.plays[0].rate).toBe(1.12);
  });
});

describe('AudioManager — limiting and stealing', () => {
  it('allows at most 3 identical starts within 100 ms', () => {
    const { manager, advance } = setup();
    const results = [];
    for (let i = 0; i < 6; i += 1) {
      results.push(manager.play('hit'));
      advance(10);
    }
    expect(results.filter((r) => r !== null)).toHaveLength(3);
    expect(manager.log().filter((e) => e.outcome === 'limited')).toHaveLength(3);
    advance(100);
    expect(manager.play('hit')).not.toBeNull();
  });

  it('honours cooldowns', () => {
    const { manager, advance } = setup();
    expect(manager.play('hover')).not.toBeNull();
    advance(20);
    expect(manager.play('hover')).toBeNull();
    advance(30);
    expect(manager.play('hover')).not.toBeNull();
  });

  it('steals the oldest instance beyond maxInstances', () => {
    const { backend, manager, advance } = setup();
    const a = manager.play('hover');
    advance(100);
    const b = manager.play('hover');
    advance(100);
    const c = manager.play('hover');
    expect([a, b, c].every((h) => h !== null)).toBe(true);
    expect(backend.isActive(a ?? -1)).toBe(false);
    expect(backend.isActive(b ?? -1)).toBe(true);
    expect(manager.activeVoices().filter((voice) => voice.id === 'hover')).toHaveLength(2);
    expect(manager.log().some((e) => e.outcome === 'stolen' && e.handle === a)).toBe(true);
  });

  it('steals the lowest-priority voice when the pool is full, and drops a newcomer that ranks lower', () => {
    const { backend, manager, advance } = setup({ maxVoices: 4 });
    const lows = [0, 1, 2].map(() => {
      advance(1);
      return manager.play('low');
    });
    advance(1);
    manager.play('high');
    advance(1);
    const extraHigh = manager.play('high');
    expect(extraHigh).not.toBeNull();
    expect(backend.isActive(lows[0] ?? -1)).toBe(false); // oldest low-priority voice made room
    expect(manager.activeVoices()).toHaveLength(4);
    // Pool now: 2 low + 2 high. Fill with highs, then a low newcomer cannot steal a high.
    advance(1);
    manager.play('high');
    advance(1);
    manager.play('high');
    advance(1);
    expect(manager.play('low')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('dropped');
  });

  it('music, ambience and voice do not count against the SFX pool', () => {
    const { manager, advance } = setup({ maxVoices: 1 });
    manager.playMusic('menuMusic', 0);
    manager.playAmbience('bed', 0);
    advance(1);
    expect(manager.play('high')).not.toBeNull();
  });
});

describe('AudioManager — mixer', () => {
  it('applies bus volume, master and mute', () => {
    const { backend, manager } = setup();
    const h = manager.play('two') ?? -1;
    expect(backend.volumes.get(h)).toBeCloseTo(1);
    manager.setVolumes({ ...VOLUMES, master: 0.5, sfx: 0.5 }, false);
    expect(backend.volumes.get(h)).toBeCloseTo(0.25);
    manager.setVolumes(VOLUMES, true);
    expect(backend.volumes.get(h)).toBe(0);
    expect(manager.play('two')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('muted');
  });

  it('ducks music under a sting with a fast attack and releases it slowly', () => {
    const { backend, manager } = setup();
    manager.playMusic('menuMusic', 0);
    const music = manager.activeVoices().find((voice) => voice.bus === 'music')?.handle ?? -1;
    expect(backend.volumes.get(music)).toBeCloseTo(0.5);
    const sting = manager.play('sting') ?? -1;
    expect(backend.volumes.get(music)).toBeCloseTo(0.125);
    expect(backend.volumeCalls.at(-1)).toMatchObject({ handle: music, rampMs: 150 });
    expect(manager.duckLevel('ambience')).toBe(0.5);
    backend.end(sting);
    expect(backend.volumes.get(music)).toBeCloseTo(0.5);
    expect(backend.volumeCalls.at(-1)).toMatchObject({ handle: music, rampMs: 700 });
  });

  it('crossfades music tracks', () => {
    const { backend, manager } = setup();
    manager.playMusic('menuMusic', 1200);
    const first = backend.plays[0];
    expect(first.volume).toBe(0); // fades in
    expect(backend.volumeCalls.at(-1)).toMatchObject({ handle: first.handle, volume: 0.5, rampMs: 1200 });
    manager.playMusic('matchMusic', 1200);
    expect(backend.stops).toContainEqual({ handle: first.handle, fadeMs: 1200 });
    expect(manager.currentMusic).toBe('matchMusic');
    manager.playMusic('matchMusic', 1200); // same track: no restart
    expect(backend.plays.filter((p) => p.key.startsWith('matchMusic'))).toHaveLength(1);
  });

  it('pans and offsets are passed through; offsets stay inside the file', () => {
    const { backend, manager } = setup();
    manager.play('two', { pan: -2, offset: 5 });
    expect(backend.plays[0].pan).toBe(-1);
    expect(backend.plays[0].offset).toBeLessThan(1);
  });

  it('exposes per-variant sync points for pre-rolled scheduling', () => {
    const { manager } = setup();
    const variant = manager.pickVariant('shatter');
    expect(variant).not.toBeNull();
    expect([0.25, 0.27]).toContain(manager.syncOf('shatter', variant));
  });
});

describe('AudioManager — unlock, visibility, failures', () => {
  it('drops one-shots before the first gesture but starts the queued music on unlock', () => {
    const { backend, manager } = setup({ unlocked: false });
    expect(manager.play('two')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('locked');
    manager.playMusic('menuMusic');
    expect(backend.plays).toHaveLength(0);
    backend.unlock();
    expect(backend.plays).toHaveLength(1);
    expect(backend.plays[0].key).toBe('menuMusic.ogg');
  });

  it('suspends output while the tab is hidden and drops one-shots', () => {
    const { backend, manager } = setup();
    manager.setHidden(true);
    expect(backend.suspended).toBe(true);
    expect(manager.play('two')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('hidden');
    manager.setHidden(false);
    expect(backend.suspended).toBe(false);
    expect(manager.play('two')).not.toBeNull();
  });

  it('a sound still loading is skipped (never played late) and plays once loaded', () => {
    const { backend, manager } = setup({ loadMode: 'manual' });
    expect(manager.play('two')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('notLoaded');
    backend.finishLoading();
    expect(manager.play('two')).not.toBeNull();
  });

  it('a file that fails to load is skipped; other variants still play; unknown ids are harmless', () => {
    const { backend, manager, advance } = setup({ failing: new Set(['hit1.ogg']) });
    for (let i = 0; i < 10; i += 1) {
      advance(200);
      manager.play('hit');
    }
    expect(backend.plays.every((p) => p.key !== 'hit1.ogg')).toBe(true);
    expect(backend.plays).toHaveLength(10);
    expect(manager.play('nope')).toBeNull();
    expect(manager.log().at(-1)?.outcome).toBe('unknown');
  });

  it('reports failed when every variant failed, and music that fails never blocks', () => {
    const { manager } = setup({ failing: new Set(['menuMusic.ogg']) });
    manager.playMusic('menuMusic');
    expect(manager.log().some((e) => e.id === 'menuMusic' && e.outcome === 'failed')).toBe(true);
  });

  it('on-demand beds are unloaded once their fade-out has ended', () => {
    const { backend, manager } = setup();
    manager.playAmbience('bed', 0);
    expect(backend.plays[0].key).toBe('bed.ogg');
    expect(backend.plays[0].volume).toBeCloseTo(0.6);
    manager.playAmbience(null, 2000);
    expect(backend.unloaded).toContain('bed.ogg');
  });

  it('a pack preload skips streamed music and beds; prefetch and playMusic fetch only the track asked for', () => {
    const { backend, manager } = setup({ loadMode: 'manual' });
    manager.preload(Object.values(DEFS));
    expect(backend.loads).not.toContain('menuMusic.ogg');
    expect(backend.loads).not.toContain('matchMusic.ogg');
    expect(backend.loads).not.toContain('bed.ogg');
    manager.playMusic('menuMusic');
    expect(backend.loads).toContain('menuMusic.ogg');
    expect(backend.loads).not.toContain('matchMusic.ogg');
    manager.prefetch('matchMusic');
    expect(backend.loads).toContain('matchMusic.ogg');
  });
});
