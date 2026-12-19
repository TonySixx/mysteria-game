import { describe, expect, it } from 'vitest';
import { PACK_NAMES, getSound, loadPack, packOf } from './registry';
import { SOUND_IDS, SOUND_PACK, type PackName } from './soundIds';
import { BUSES } from './types';

describe('sound registry', () => {
  it('finds every pack file', () => {
    expect([...PACK_NAMES].sort()).toEqual(['match', 'menu', 'music', 'store', 'ui']);
  });

  // Pack modules reference their files as `new URL(…, import.meta.url)`: loading every pack
  // imports no audio file, so this stays well under a second.
  it('every published id is defined by the pack the index names, with ogg + mp3 sources', async () => {
    await Promise.all(PACK_NAMES.map((pack) => loadPack(pack)));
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
  });

  it('sources resolve to the shipped files', async () => {
    const { existsSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    await Promise.all(PACK_NAMES.map((pack) => loadPack(pack)));
    for (const id of SOUND_IDS) {
      for (const variant of getSound(id)?.variants ?? []) {
        for (const src of variant.src) {
          const path = src.startsWith('file:') ? fileURLToPath(src) : null;
          if (path) expect(existsSync(path), `${id}: ${src}`).toBe(true);
          else expect(src, id).toMatch(/\/src\/assets\/|^data:audio\//);
        }
      }
    }
  });

  it('unknown packs resolve empty instead of throwing', async () => {
    await expect(loadPack('nope' as PackName)).resolves.toEqual([]);
  });
});
