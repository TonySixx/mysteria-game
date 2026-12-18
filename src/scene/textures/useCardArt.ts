import { useEffect, useState } from 'react';
import { TextureLoader, type Texture } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { CardArtCache, type ArtSize } from './cardArtCache';

let cache: CardArtCache | null = null;

/** The app-wide card art cache (created on first use, budget follows the quality tier). */
export function cardArtCache(): CardArtCache {
  if (!cache) {
    cache = new CardArtCache({ loader: new TextureLoader(), budgetBytes: useQuality.getState().settings.artBudgetMB * 1024 * 1024 });
    useQuality.subscribe((s) => cache?.setBudget(s.settings.artBudgetMB * 1024 * 1024));
  }
  return cache;
}

/** Card art texture for `key` (card.image), or null while loading / missing. */
export function useCardArt(key: string | null | undefined, size: ArtSize = 512): Texture | null {
  const [texture, setTexture] = useState<Texture | null>(null);
  useEffect(() => {
    if (!key) return;
    const handle = cardArtCache().acquire(key, size, () => setTexture(handle.texture));
    // Already cached: the change callback will not fire again.
    if (handle.texture) queueMicrotask(() => setTexture(handle.texture));
    return () => {
      handle.release();
      setTexture(null);
    };
  }, [key, size]);
  return key ? texture : null;
}
