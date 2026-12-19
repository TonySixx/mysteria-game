import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings/settingsStore';
import { busVolumes } from './index';
import { PACK_NAMES, listSounds, loadPack } from './registry';
import type { SoundDef } from './types';

/**
 * Mix balance from the measured loudness of every file (LUFS, from the library manifest and
 * ffmpeg ebur128) × the definition volume × the default settings' bus volumes. This checks the
 * intended ORDER of the mix; how it actually sounds on speakers still needs a human ear.
 */
const bus = busVolumes(DEFAULT_SETTINGS.volume);
const db = (gain: number) => 20 * Math.log10(gain);

function loudness(def: SoundDef): number {
  const values = def.variants.map((v) => v.lufs).filter((v): v is number => typeof v === 'number');
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(values.length, 1);
  return mean + db(def.volume ?? 1) + db(bus[def.bus]);
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

let defs: SoundDef[] = [];
const L = (id: string) => {
  const def = defs.find((d) => d.id === id);
  if (!def) throw new Error(`no sound ${id}`);
  return loudness(def);
};

beforeAll(async () => {
  for (const pack of PACK_NAMES) await loadPack(pack);
  defs = listSounds();
}, 60_000);

describe('mix balance (default settings)', () => {
  it('every file has a loudness measurement', () => {
    for (const def of defs) for (const v of def.variants) expect(typeof v.lufs, def.id).toBe('number');
  });

  it('keeps everything inside a sane window and nothing hotter than the biggest moments', () => {
    const all = defs.map((d) => ({ id: d.id, l: loudness(d) }));
    for (const { id, l } of all) {
      expect(l, id).toBeLessThanOrEqual(-15);
      expect(l, id).toBeGreaterThanOrEqual(-34);
    }
    const loudest = Math.max(...all.map((a) => a.l));
    expect(Math.min(L('match.victory'), L('spell.fire.aoe'))).toBeGreaterThanOrEqual(loudest - 0.01);
  });

  it('orders the mix: beds < UI < table handling < combat < big moments', () => {
    const ui = defs.filter((d) => d.pack === 'ui').map(loudness);
    const combat = ['unit.impact.light', 'unit.impact.heavy', 'hero.damage.light', 'hero.damage.heavy', 'unit.death', 'spell.fire.impact', 'spell.frost.impact'].map(L);
    const handling = ['card.draw', 'card.play.whoosh', 'mana.fill', 'card.pickup'].map(L);
    const big = ['match.victory', 'match.defeat', 'unit.summon.legendary', 'hero.death', 'spell.fire.aoe'].map(L);
    expect(Math.max(L('amb.match'), L('amb.menu'))).toBeLessThan(Math.min(...ui));
    expect(Math.max(...ui)).toBeLessThan(median(handling) + 0.01);
    expect(Math.max(...handling)).toBeLessThan(Math.min(...combat));
    expect(Math.min(...big)).toBeGreaterThanOrEqual(median(combat) - 0.01);
    expect(median(big)).toBeGreaterThan(median(combat) + 0.4);
  });

  it('voices are clear: within 4 dB of the combat sounds, and music sits under them', () => {
    const voices = defs.filter((d) => d.bus === 'voice').map(loudness);
    const combat = median(['unit.impact.light', 'unit.impact.heavy', 'hero.damage.light', 'spell.fire.impact'].map(L));
    for (const v of voices) expect(v).toBeGreaterThan(combat - 4);
    expect(Math.max(L('music.menu'), L('music.match'))).toBeLessThan(Math.min(...voices) - 1.5);
    // Voice lines duck the music further (−9 dB) while they speak.
    const voiceDuck = defs.find((d) => d.id === 'voice.intro.mage')?.duck?.music ?? 1;
    expect(db(voiceDuck)).toBeLessThan(-6);
  });
});
