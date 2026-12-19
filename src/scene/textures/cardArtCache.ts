/**
 * Card-art textures for the 3D scene: ref-counted, LRU-evicted, budgeted per quality tier
 * (ARCHITECTURE.md §6.9). URLs come from `src/lib/cardAssets.ts` (the single name → file lookup,
 * with the upscaled 512 / 1024 variants and a fallback to the legacy 256 file). The art window's
 * focal point is per card: `setArtFocus(material, getCardArtFocus(key))` where the texture is
 * bound. Individual textures, no atlas:
 * art is large, loaded lazily and shown in varying sets, so an atlas would waste memory.
 */
import { LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace, type Texture } from 'three';
import { getCardArtUrl } from '../../lib/cardAssets';
import { log } from '../../core/log';

export type ArtSize = 512 | 1024;

export interface TextureLoaderLike {
  load(url: string, onLoad: (texture: Texture) => void, onProgress?: unknown, onError?: (err: unknown) => void): Texture;
}

export interface ArtHandle {
  /** Loaded texture, or null while loading / when the art is missing. */
  readonly texture: Texture | null;
  release(): void;
}

interface Entry {
  url: string;
  texture: Texture | null;
  bytes: number;
  refs: number;
  lastUsed: number;
  failed: boolean;
  listeners: Set<() => void>;
}

export interface CardArtCacheOptions {
  loader: TextureLoaderLike;
  /** Budget for textures nobody uses any more (in-use textures are never evicted). */
  budgetBytes: number;
  resolveUrl?: (key: string, size: ArtSize) => string | undefined;
  now?: () => number;
  /** Max anisotropy from the renderer (set by CanvasHost). */
  anisotropy?: number;
}

/** Estimated GPU bytes of an RGBA8 texture with mipmaps. */
export function textureBytes(width: number, height: number): number {
  return Math.round(width * height * 4 * 1.34);
}

/** The variant of `size` (falls back to the legacy file when a card has none). */
export function defaultArtUrl(key: string, size: ArtSize): string | undefined {
  return getCardArtUrl(key, size);
}

export class CardArtCache {
  private entries = new Map<string, Entry>();
  private opts: Required<Omit<CardArtCacheOptions, 'anisotropy'>> & { anisotropy: number };

  constructor(opts: CardArtCacheOptions) {
    this.opts = { resolveUrl: defaultArtUrl, now: () => performance.now(), anisotropy: 4, ...opts };
  }

  setBudget(bytes: number): void {
    this.opts.budgetBytes = bytes;
    this.evict();
  }

  /** Take a reference; `onChange` fires when the texture arrives. Always `release()` the handle. */
  acquire(key: string, size: ArtSize, onChange?: () => void): ArtHandle {
    const url = this.opts.resolveUrl(key, size);
    if (!url) {
      log.warnOnce('art', key, `no card art for "${key}"`);
      return { texture: null, release: () => undefined };
    }
    let entry = this.entries.get(url);
    if (!entry) {
      entry = { url, texture: null, bytes: 0, refs: 0, lastUsed: 0, failed: false, listeners: new Set() };
      this.entries.set(url, entry);
      this.load(entry);
    }
    const e = entry;
    e.refs += 1;
    e.lastUsed = this.opts.now();
    if (onChange) e.listeners.add(onChange);
    let released = false;
    return {
      get texture() {
        return e.texture;
      },
      release: () => {
        if (released) return;
        released = true;
        e.refs -= 1;
        e.lastUsed = this.opts.now();
        if (onChange) e.listeners.delete(onChange);
        this.evict();
      },
    };
  }

  /** Warm the cache (pack opening, deck builder page) without holding a reference. */
  preload(keys: string[], size: ArtSize): void {
    for (const key of keys) this.acquire(key, size).release();
  }

  get stats(): { entries: number; bytes: number; inUse: number } {
    let bytes = 0;
    let inUse = 0;
    for (const e of this.entries.values()) {
      bytes += e.bytes;
      if (e.refs > 0) inUse += 1;
    }
    return { entries: this.entries.size, bytes, inUse };
  }

  /** WebGL context lost: GPU copies are gone. Drop everything; holders re-acquire on remount. */
  disposeAll(): void {
    for (const e of this.entries.values()) e.texture?.dispose();
    this.entries.clear();
  }

  private load(entry: Entry): void {
    this.opts.loader.load(
      entry.url,
      (texture) => {
        if (this.entries.get(entry.url) !== entry) {
          texture.dispose();
          return;
        }
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = this.opts.anisotropy;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        const image = texture.image as { width?: number; height?: number } | undefined;
        entry.texture = texture;
        entry.bytes = textureBytes(image?.width ?? 512, image?.height ?? 512);
        for (const listener of [...entry.listeners]) listener();
        this.evict();
      },
      undefined,
      (err) => {
        entry.failed = true;
        log.warnOnce('art', entry.url, `failed to load ${entry.url}`, err);
      },
    );
  }

  private evict(): void {
    let total = 0;
    for (const e of this.entries.values()) total += e.bytes;
    if (total <= this.opts.budgetBytes) return;
    const idle = [...this.entries.values()].filter((e) => e.refs <= 0 && e.texture).sort((a, b) => a.lastUsed - b.lastUsed);
    for (const e of idle) {
      if (total <= this.opts.budgetBytes) break;
      e.texture?.dispose();
      total -= e.bytes;
      this.entries.delete(e.url);
    }
  }
}
