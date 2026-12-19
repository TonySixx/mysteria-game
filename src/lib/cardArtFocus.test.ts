import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARD_ART_FOCUS_TABLE, DEFAULT_CARD_ART_FOCUS, NO_ROUND_WINDOW, getCardArtFocus, getHeroPortraitFocus, hasCardArtFocus } from './cardArtFocus';

const HERE = dirname(fileURLToPath(import.meta.url));
const shipped = readdirSync(join(HERE, '..', 'assets', 'images', 'card-art', '512'))
  .filter((f) => f.endsWith('.webp'))
  .map((f) => f.replace(/\.webp$/, ''));

describe('card-art focus table', () => {
  it('has a reviewed entry for every art shown in a round window', () => {
    const missing = shipped.filter((name) => !NO_ROUND_WINDOW.includes(name) && !hasCardArtFocus(name));
    expect(missing, 'review the new art with tools/cardart/qa_sheet.py --mode review').toEqual([]);
    expect(Object.keys(CARD_ART_FOCUS_TABLE).length).toBeGreaterThanOrEqual(175);
  });

  it('has no entries for art that does not exist', () => {
    const stale = Object.keys(CARD_ART_FOCUS_TABLE).filter((name) => !shipped.includes(name));
    expect(stale).toEqual([]);
  });

  it('holds values the shader can honour (centre not silently clamped, sane zoom)', () => {
    for (const [name, [x, y, scale]] of Object.entries(CARD_ART_FOCUS_TABLE)) {
      expect(scale, name).toBeGreaterThanOrEqual(1);
      expect(scale, name).toBeLessThanOrEqual(1.6);
      const half = 0.5 / scale;
      for (const v of [x, y]) {
        const clamped = Math.min(Math.max(v, half), 1 - half);
        expect(Math.abs(clamped - v), `${name}: centre ${v} is clamped to ${clamped.toFixed(3)} at scale ${scale}`).toBeLessThanOrEqual(0.01);
      }
    }
  });
});

describe('getCardArtFocus', () => {
  it('converts the table (y down) to texture UV (y up)', () => {
    const [x, yDown, scale] = CARD_ART_FOCUS_TABLE['battle-mage'];
    expect(getCardArtFocus('battleMage')).toEqual({ x, y: 1 - yDown, scale });
    expect(getCardArtFocus('battle-mage')).toEqual(getCardArtFocus('battleMage'));
  });

  it('returns the centred default for reviewed-centred and unknown art', () => {
    expect(getCardArtFocus('fireball')).toEqual(DEFAULT_CARD_ART_FOCUS);
    expect(getCardArtFocus('noSuchCard')).toEqual(DEFAULT_CARD_ART_FOCUS);
    expect(getCardArtFocus('constructor')).toEqual(DEFAULT_CARD_ART_FOCUS);
    expect(hasCardArtFocus('constructor')).toBe(false);
    const copy = getCardArtFocus('noSuchCard');
    copy.x = 0.9;
    expect(DEFAULT_CARD_ART_FOCUS.x).toBe(0.5);
  });

  it('maps hero image keys to their portraits', () => {
    expect(getHeroPortraitFocus('mage')).toEqual(getCardArtFocus('fire-mage-hero'));
    expect(getHeroPortraitFocus('frostmage')).toEqual(getCardArtFocus('frost-mage-hero'));
    expect(getHeroPortraitFocus('priest')).toEqual(getCardArtFocus('priest-hero'));
    expect(hasCardArtFocus('fire-mage-hero')).toBe(true);
  });
});
