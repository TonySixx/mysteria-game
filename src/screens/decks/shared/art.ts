/**
 * The one place the deck and collection screens resolve card art and video (WP-CARDART's
 * `src/lib/cardAssets.ts`). Sizes: list rows and drag ghosts 256, grid tiles 512 (≈200 CSS px
 * at DPR 2), the inspect view 1024. Unknown keys show the visible placeholder (PARITY 110).
 */
import { getCardArtUrlOrPlaceholder, getCardVideoUrl, type CardArtSize } from '../../../lib/cardAssets';

export type ArtSize = 'thumb' | 'tile' | 'large';

const PIXELS: Readonly<Record<ArtSize, CardArtSize>> = { thumb: 256, tile: 512, large: 1024 };

export function cardArtUrl(key: string, size: ArtSize = 'tile'): string {
  return getCardArtUrlOrPlaceholder(key, PIXELS[size]);
}

/** Animated art (the 24 legendaries, PARITY 97), or undefined. */
export function cardVideoUrl(key: string): string | undefined {
  return getCardVideoUrl(key);
}
