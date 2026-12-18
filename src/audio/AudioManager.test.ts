import { describe, expect, it } from 'vitest';
import { AudioManager, type AudioBackend } from './AudioManager';
import type { SoundDef } from './types';
import { getSound } from './registry';

function fakeBackend() {
  let next = 0;
  const volumes = new Map<number, number>();
  const plays: string[] = [];
  const backend: AudioBackend = {
    play: (url, opts) => {
      next += 1;
      plays.push(url);
      volumes.set(next, opts.volume);
      return next;
    },
    stop: () => undefined,
    setVolume: (h, v) => void volumes.set(h, v),
    preload: () => undefined,
  };
  return { backend, volumes, plays };
}

const defs: Record<string, SoundDef> = {
  hit: { id: 'hit', bus: 'sfx', variants: ['a', 'b', 'c'], cooldownMs: 50 },
  music: { id: 'music', bus: 'music', variants: ['m'], loop: true },
  voice: { id: 'voice', bus: 'voice', variants: ['v'], duck: { buses: ['music'], to: 0.3 } },
};
const volumes = { master: 1, music: 0.5, sfx: 1, voice: 1, ui: 1 };

describe('AudioManager', () => {
  it('never repeats a variant twice in a row and honours cooldowns', () => {
    const { backend, plays } = fakeBackend();
    let t = 0;
    const rolls = [0.1, 0.1, 0.1];
    const audio = new AudioManager(backend, (id) => defs[id], volumes, () => t, () => rolls.shift() ?? 0.1);
    audio.play('hit');
    t += 10;
    expect(audio.play('hit')).toBeNull(); // cooldown
    t += 100;
    audio.play('hit');
    expect(plays[0]).not.toBe(plays[1]);
  });

  it('applies bus volumes and ducks music under a voice line', () => {
    const { backend, volumes: vols } = fakeBackend();
    const audio = new AudioManager(backend, (id) => defs[id], volumes, () => 0);
    const music = audio.play('music') ?? -1;
    expect(vols.get(music)).toBeCloseTo(0.5);
    const voice = audio.play('voice') ?? -1;
    expect(vols.get(music)).toBeCloseTo(0.15);
    audio.ended(voice);
    expect(vols.get(music)).toBeCloseTo(0.5);
    audio.setVolumes(volumes, true);
    expect(vols.get(music)).toBe(0);
  });

  it('the legacy pack registers the 1.x sounds', () => {
    expect(getSound('turn.start')?.variants[0]).toMatch(/turn/);
    expect(getSound('music.match')?.loop).toBe(true);
  });
});
