import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergePersisted } from './settingsStore';

describe('settings persistence merge', () => {
  it('keeps the default for a volume bus the stored object lacks', () => {
    const stored = { volume: { master: 0.3, music: 0.2, sfx: 0.1, voice: 0.4, ui: 0.5 }, muted: true };
    const merged = mergePersisted(stored, DEFAULT_SETTINGS);
    expect(merged.volume).toEqual({ master: 0.3, music: 0.2, sfx: 0.1, voice: 0.4, ui: 0.5, ambience: 0.8 });
    expect(merged.muted).toBe(true);
  });
  it('clamps and ignores malformed volumes', () => {
    const merged = mergePersisted({ volume: { master: 3, music: 'loud', sfx: Number.NaN } }, DEFAULT_SETTINGS);
    expect(merged.volume.master).toBe(1);
    expect(merged.volume.music).toBe(DEFAULT_SETTINGS.volume.music);
    expect(merged.volume.sfx).toBe(DEFAULT_SETTINGS.volume.sfx);
  });
  it('drops unknown keys and survives garbage', () => {
    expect(mergePersisted({ hacked: 1 } as unknown, DEFAULT_SETTINGS)).not.toHaveProperty('hacked');
    expect(mergePersisted(null, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    expect(mergePersisted('x', DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});
