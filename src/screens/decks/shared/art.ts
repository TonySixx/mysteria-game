/**
 * The one place the deck and collection screens resolve card art and video (WP-CARDART's
 * `src/lib/cardAssets.ts`). When the sized variants land (`getCardArtUrl(key, 256 | 512 | 1024)`)
 * only this file changes.
 */
import { getCardArtUrl, getCardVideoUrl } from '../../../lib/cardAssets';

export type ArtSize = 'thumb' | 'tile' | 'large';

const FALLBACK_KEY = 'cardBack';

/** Art URL of a card (placeholder art for unknown keys, PARITY 110). */
export function cardArtUrl(key: string, size: ArtSize = 'tile'): string | undefined {
  void size; // the 256 px legacy art serves every size until WP-CARDART's sized variants exist
  return getCardArtUrl(key) ?? getCardArtUrl(FALLBACK_KEY);
}

/** Animated art (the 24 legendaries, PARITY 97), or undefined. */
export function cardVideoUrl(key: string): string | undefined {
  return getCardVideoUrl(key);
}
