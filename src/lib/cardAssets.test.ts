import { describe, expect, it } from 'vitest';
import {
  IMAGE_EXTENSION_PRIORITY,
  buildAssetIndex,
  getCardArtUrl,
  getCardVideoUrl,
  toAssetName,
} from './cardAssets';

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
  });

  it('resolves the real card art and videos', () => {
    expect(getCardArtUrl('earthGolem')).toMatch(/earth-golem\.(webp|png)/);
    expect(getCardArtUrl('coinImage')).toMatch(/mana-coin\.(webp|png)/);
    expect(getCardVideoUrl('phoenix')).toMatch(/phoenix\.(webm|mp4)/);
    expect(getCardVideoUrl('earthGolem')).toBeUndefined();
    expect(getCardArtUrl('noSuchCard')).toBeUndefined();
  });
});
