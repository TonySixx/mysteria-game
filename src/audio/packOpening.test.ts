import { beforeAll, describe, expect, it } from 'vitest';
import { AudioService } from './index';
import { loadPack } from './registry';
import { packOpeningAudio } from './packOpening';
import { FakeBackend } from './testing/fakeBackend';

function setup() {
  let now = 0;
  const service = new AudioService();
  const backend = new FakeBackend({ now: () => now });
  service.attach(backend, { now: () => now, random: () => 0.5 });
  const timers: Array<{ fn: () => void; at: number }> = [];
  const pack = packOpeningAudio({
    service,
    setTimer: (fn, ms) => {
      const t = { fn, at: now + ms };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => timers.splice(timers.indexOf(t as (typeof timers)[number]), 1),
  });
  const advance = (ms: number) => {
    now += ms;
    for (const t of [...timers].filter((x) => x.at <= now)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
  };
  const played = () => service.manager?.log().filter((e) => e.outcome === 'played') ?? [];
  return { service, backend, pack, advance, played, timers };
}

// The first import of a pack module is transformed on demand: slow on a busy machine.
beforeAll(async () => {
  await Promise.all([loadPack('ui'), loadPack('store')]);
}, 60_000);

describe('packOpeningAudio', () => {
  it('times the charge so its peak lands on the burst, then tears and bursts', async () => {
    const s = setup();
    await s.service.loadPack('store');
    s.pack.pickup();
    s.pack.charge(2);
    expect(s.played().map((e) => e.id)).toEqual(['pack.pickup']);
    s.advance(400); // 2 s − 1.6 s pre-roll
    expect(s.played().map((e) => e.id)).toEqual(['pack.pickup', 'pack.charge']);
    s.advance(1600);
    s.pack.open();
    const ids = s.played().map((e) => e.id);
    expect(ids.slice(-2)).toEqual(['pack.tear', 'pack.burst']);
    const charge = s.played().find((e) => e.id === 'pack.charge')?.handle;
    expect(s.backend.stops.some((x) => x.handle === charge)).toBe(true);
  });

  it('a short wait starts the charge part-way so the burst is still on its peak', async () => {
    const s = setup();
    await s.service.loadPack('store');
    s.pack.charge(0.5);
    const entry = s.played().find((e) => e.id === 'pack.charge');
    expect(entry?.offset).toBeCloseTo(1.1, 2);
  });

  it('reveals by rarity at the requested moment, panned', async () => {
    const s = setup();
    await s.service.loadPack('store');
    s.pack.flip({ pan: -0.4 });
    s.pack.reveal('legendary', { pan: 0.3, inSeconds: 0.5 });
    s.pack.reveal('common', { pan: -0.3 });
    expect(s.played().map((e) => e.id)).toEqual(['pack.flip', 'pack.reveal.common']);
    s.advance(500 - 316);
    const legendary = s.played().find((e) => e.id === 'pack.reveal.legendary');
    expect(legendary?.pan).toBeCloseTo(0.3);
    s.pack.stop();
    expect(s.timers).toHaveLength(0);
  });
});
