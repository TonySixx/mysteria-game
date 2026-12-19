import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CARD_ART_PLACEHOLDER_URL,
  CARD_ART_SIZES,
  IMAGE_EXTENSION_PRIORITY,
  buildAssetIndex,
  getCardArtUrl,
  getCardArtUrlOrPlaceholder,
  getCardBackUrl,
  getCardVideoUrl,
  getHeroPortraitUrl,
  getHeroPowerIconUrl,
  getPackImageUrl,
  hasCardArtSize,
  pickCardArtSize,
  toAssetName,
} from './cardAssets';

// Plain paths, not `new URL(…, import.meta.url)` (Vite rewrites that pattern into asset URLs).
const HERE = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(join(HERE, path), 'utf8');

/**
 * `{ key: file }` of an object literal in a legacy component whose values are default imports of
 * asset files, e.g. `export const cardImages = { 'earthGolem': earthGolem }` with
 * `import earthGolem from '../../assets/images/earth-golem.png'`. The legacy 1.x screens are
 * the reference for every key the game data uses.
 */
function legacyMap(path: string, objectName: string): Map<string, string> {
  const text = source(path);
  const imports = new Map([...text.matchAll(/^import\s+(\w+)\s+from\s+['"][^'"]*\/assets\/(?:images|videos)\/([^'"]+)['"]/gm)].map((m) => [m[1], m[2]]));
  const body = new RegExp(`const ${objectName} = \\{([\\s\\S]*?)\\n\\};`).exec(text)?.[1] ?? '';
  const out = new Map<string, string>();
  for (const m of body.matchAll(/['"]?([\w-]+)['"]?\s*:\s*(\w+)/g)) {
    const file = imports.get(m[2]);
    if (file) out.set(m[1], file);
  }
  return out;
}

const fileOf = (url: string | undefined) => url?.split('/').pop()?.split('?')[0];

describe('card asset lookup', () => {
  it('maps card keys to file names', () => {
    expect(toAssetName('earthGolem')).toBe('earth-golem');
    expect(toAssetName('fireball')).toBe('fireball');
    expect(toAssetName('earth-golem')).toBe('earth-golem');
    expect(toAssetName('coinImage')).toBe('mana-coin');
  });

  it('prefers WebP over PNG for the same name, regardless of order', () => {
    const index = buildAssetIndex(
      {
        '../assets/images/earth-golem.png': '/a/earth-golem.png',
        '../assets/images/earth-golem.webp': '/a/earth-golem.webp',
        '../assets/images/fireball.png': '/a/fireball.png',
        '../assets/images/notes.txt': '/a/notes.txt',
      },
      IMAGE_EXTENSION_PRIORITY,
    );
    expect(index.get('earth-golem')).toBe('/a/earth-golem.webp');
    expect(index.get('fireball')).toBe('/a/fireball.png');
    expect(index.has('notes')).toBe(false);

    const reversed = buildAssetIndex(
      {
        '../assets/images/earth-golem.webp': '/a/earth-golem.webp',
        '../assets/images/earth-golem.png': '/a/earth-golem.png',
      },
      IMAGE_EXTENSION_PRIORITY,
    );
    expect(reversed.get('earth-golem')).toBe('/a/earth-golem.webp');
  });

  it('matches names and extensions case-insensitively', () => {
    const index = buildAssetIndex(
      {
        '../assets/images/Earth-Golem.PNG': '/a/Earth-Golem.PNG',
        '../assets/images/earth-golem.WebP': '/a/earth-golem.WebP',
        '../assets/images/Fireball.JPG': '/a/Fireball.JPG',
      },
      IMAGE_EXTENSION_PRIORITY,
    );
    expect(index.get('earth-golem')).toBe('/a/earth-golem.WebP');
    expect(index.get('fireball')).toBe('/a/Fireball.JPG');
  });

  it('resolves the real card art and videos', () => {
    expect(getCardArtUrl('earthGolem')).toMatch(/earth-golem\.(webp|png)/);
    expect(getCardArtUrl('coinImage')).toMatch(/mana-coin\.(webp|png)/);
    expect(getCardVideoUrl('phoenix')).toMatch(/phoenix\.(webm|mp4)/);
    expect(getCardVideoUrl('earthGolem')).toBeUndefined();
    expect(getCardArtUrl('noSuchCard')).toBeUndefined();
  });
});

describe('legacy keys of the 1.x screens', () => {
  const cards = legacyMap('../components/deck/DeckBuilder.jsx', 'cardImages');
  const videos = legacyMap('../components/deck/DeckBuilder.jsx', 'cardVideos');
  const heroes = legacyMap('../components/profile/HeroSelector.jsx', 'heroImages');
  const powers = legacyMap('../components/profile/HeroSelector.jsx', 'heroAbilities');

  it('found the legacy maps', () => {
    expect(cards.size).toBeGreaterThanOrEqual(160); // 154 cards + tokens
    expect(videos.size).toBe(24);
    expect(heroes.size).toBe(6);
    expect(powers.size).toBe(6);
  });

  it('legacy lookups are unchanged: no size and 256 return the same file the 1.x screens import', () => {
    for (const [key, file] of cards) {
      expect(fileOf(getCardArtUrl(key)), key).toBe(file);
      expect(getCardArtUrl(key, 256), key).toBe(getCardArtUrl(key));
    }
  });

  it('every card and token key resolves at every size, 512/1024 to the upscaled WebP', () => {
    for (const [key, file] of cards) {
      const name = file.replace(/\.[^.]+$/, '');
      for (const size of CARD_ART_SIZES) expect(getCardArtUrl(key, size), `${key}@${size}`).toBeTruthy();
      expect(getCardArtUrl(key, 512), key).toMatch(new RegExp(`card-art/512/${name}\\.webp$`));
      expect(getCardArtUrl(key, 1024), key).toMatch(new RegExp(`card-art/1024/${name}\\.webp$`));
      expect(hasCardArtSize(key, 512) && hasCardArtSize(key, 1024), key).toBe(true);
    }
  });

  it('all 24 legendary videos resolve (PARITY 109)', () => {
    for (const [key, file] of videos) expect(fileOf(getCardVideoUrl(key)), key).toBe(file);
  });

  it('hero portraits and power icons resolve by hero image key at every size', () => {
    for (const [hero, file] of heroes) {
      const name = file.replace(/\.[^.]+$/, '');
      expect(fileOf(getHeroPortraitUrl(hero)), hero).toBe(file);
      expect(getHeroPortraitUrl(hero, 512), hero).toMatch(new RegExp(`card-art/512/${name}\\.webp$`));
      expect(getHeroPortraitUrl(hero, 1024), hero).toMatch(new RegExp(`card-art/1024/${name}\\.webp$`));
    }
    for (const [hero, file] of powers) {
      const name = file.replace(/\.[^.]+$/, '');
      expect(fileOf(getHeroPowerIconUrl(hero)), hero).toBe(file);
      expect(getHeroPowerIconUrl(hero, 1024), hero).toMatch(new RegExp(`card-art/1024/${name}\\.webp$`));
    }
  });

  it('packs and the card back resolve at every size', () => {
    for (const size of CARD_ART_SIZES) {
      expect(getPackImageUrl('basic_pack', size)).toBeTruthy();
      expect(getPackImageUrl('premium', size)).toBeTruthy();
      expect(getCardBackUrl(size)).toBeTruthy();
    }
    expect(fileOf(getPackImageUrl('premium_pack'))).toBe('premium_pack.png');
    expect(getPackImageUrl('basic', 512)).toMatch(/card-art\/512\/basic_pack\.webp$/);
    expect(fileOf(getCardBackUrl())).toBe('card-back.png');
    expect(getCardBackUrl(1024)).toMatch(/card-art\/1024\/card-back\.webp$/);
  });
});

describe('size variants', () => {
  afterEach(() => vi.restoreAllMocks());

  it('every shipped variant has both sizes and a legacy 256 file', () => {
    const dir = (size: number) => readdirSync(join(HERE, '..', 'assets', 'images', 'card-art', String(size))).sort();
    expect(dir(512)).toEqual(dir(1024));
    expect(dir(512).length).toBeGreaterThanOrEqual(175);
    for (const file of dir(512)) {
      const name = file.replace(/\.webp$/, '');
      expect(hasCardArtSize(name, 256), name).toBe(true);
    }
  });

  it('falls back to the legacy file when a name has no variant', () => {
    expect(hasCardArtSize('background', 512)).toBe(false);
    expect(getCardArtUrl('background', 1024)).toBe(getCardArtUrl('background'));
    expect(getCardArtUrl('noSuchCard', 512)).toBeUndefined();
  });

  it('picks the smallest variant that covers the displayed pixels', () => {
    expect(pickCardArtSize(120)).toBe(256);
    expect(pickCardArtSize(256)).toBe(256);
    expect(pickCardArtSize(360)).toBe(512);
    expect(pickCardArtSize(512)).toBe(512);
    expect(pickCardArtSize(700)).toBe(1024);
    expect(pickCardArtSize(4000)).toBe(1024);
  });

  it('unknown keys get a visible placeholder and one warning (PARITY 110)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(CARD_ART_PLACEHOLDER_URL).toBeTruthy();
    expect(getCardArtUrlOrPlaceholder('noSuchCardEver', 512)).toBe(CARD_ART_PLACEHOLDER_URL);
    expect(getCardArtUrlOrPlaceholder('noSuchCardEver', 1024)).toBe(CARD_ART_PLACEHOLDER_URL);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(getCardArtUrlOrPlaceholder('earthGolem', 512)).toBe(getCardArtUrl('earthGolem', 512));
  });
});
