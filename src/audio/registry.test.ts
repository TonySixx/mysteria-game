import { describe, expect, it } from 'vitest';
import { PACK_NAMES, getSound, loadPack, packOf } from './registry';
import { SOUND_IDS, SOUND_PACK, type PackName } from './soundIds';
import { BUSES } from './types';

describe('sound registry', () => {
  it('finds every pack file', () => {
    expect([...PACK_NAMES].sort()).toEqual(['match', 'menu', 'music', 'store', 'ui']);
  });

  it('every published id is defined by the pack the index names, with ogg + mp3 sources', async () => {
    for (const pack of PACK_NAMES) await loadPack(pack);
    for (const id of SOUND_IDS) {
      const def = getSound(id);
      expect(def, id).toBeDefined();
      if (!def) continue;
      expect(def.pack).toBe(SOUND_PACK[id]);
      expect(packOf(id)).toBe(def.pack);
      expect(BUSES).toContain(def.bus);
      expect(def.variants.length, id).toBeGreaterThan(0);
      for (const variant of def.variants) {
        if (!def.stream) {
          expect(variant.src[0], id).toMatch(/\.ogg/);
          expect(variant.src[1], id).toMatch(/\.mp3/);
        }
        expect(variant.sync).toBeGreaterThanOrEqual(0);
        expect(variant.sync).toBeLessThan(variant.duration);
      }
      expect(def.volume ?? 1).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  it('unknown packs resolve empty instead of throwing', async () => {
    await expect(loadPack('nope' as PackName)).resolves.toEqual([]);
  });
});
