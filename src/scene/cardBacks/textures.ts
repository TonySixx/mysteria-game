import {
  ClampToEdgeWrapping,
  DataTexture,
  ImageBitmapLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import { log } from '../../core/log';
import noiseUrl from '../../assets/images/card-backs/shared/noise-256.webp';

/**
 * Ref-counted textures for card backs. Few and small (≤ 9 designs × albedo + mask), so no LRU:
 * a texture is disposed a moment after its last user lets go (the delay absorbs React
 * StrictMode remounts and quick screen swaps).
 */

export type TextureKind = 'albedo' | 'mask' | 'noise';

interface Entry {
  texture: Texture;
  refs: number;
  loaded: boolean;
  listeners: Set<(t: Texture) => void>;
  disposeTimer: ReturnType<typeof setTimeout> | null;
}

const DISPOSE_DELAY_MS = 4000;
const entries = new Map<string, Entry>();
let loader: TextureLoader | null = null;
let bitmapLoader: ImageBitmapLoader | null = null;
let anisotropy = 4;

/** Called by the material layer with the renderer's limit (capped at 8). */
export function setCardBackAnisotropy(max: number): void {
  anisotropy = Math.max(1, Math.min(8, max));
}

function configure(texture: Texture, kind: TextureKind): void {
  if (kind === 'albedo') {
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = anisotropy;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  } else if (kind === 'mask') {
    texture.colorSpace = NoColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  } else {
    // Sampled with polar / scrolling coordinates: no mipmaps, so seams never pick a wrong level.
    texture.colorSpace = NoColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.wrapS = texture.wrapT = RepeatWrapping;
  }
}

function loadImage(url: string, done: (t: Texture) => void, fail: (err: unknown) => void): Texture {
  loader ??= new TextureLoader();
  return loader.load(url, done, undefined, fail);
}

function canDecodeUnpremultiplied(): boolean {
  return typeof createImageBitmap === 'function';
}

/**
 * Masks keep data in RGB under a near-zero A (gilding). An HTMLImageElement may be decoded
 * premultiplied (WebKit), which would wipe that RGB; an ImageBitmap with premultiplyAlpha
 * 'none' keeps it. The bitmap is flipped at decode time (same orientation as the albedo with
 * three's default flipY) because WebGL cannot flip ImageBitmaps on upload.
 */
function loadMaskBitmap(url: string, done: (t: Texture) => void, fail: (err: unknown) => void): Texture {
  bitmapLoader ??= new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const texture = new Texture();
  texture.flipY = false;
  texture.premultiplyAlpha = false;
  bitmapLoader.load(
    url,
    (bitmap) => {
      texture.image = bitmap;
      texture.needsUpdate = true;
      done(texture);
    },
    undefined,
    fail,
  );
  return texture;
}

export interface TextureHandle {
  readonly texture: Texture;
  readonly loaded: boolean;
  /** Runs once when the image has arrived (immediately if it already has). */
  onLoad(cb: (t: Texture) => void): void;
  release(): void;
}

export function acquireTexture(url: string, kind: TextureKind): TextureHandle {
  const key = `${kind}|${url}`;
  let entry = entries.get(key);
  if (!entry) {
    const created: Entry = { texture: null as unknown as Texture, refs: 0, loaded: false, listeners: new Set(), disposeTimer: null };
    const done = (t: Texture) => {
      created.loaded = true;
      for (const cb of [...created.listeners]) cb(t);
      created.listeners.clear();
    };
    const fail = (err: unknown) => log.warnOnce('cardBacks', url, `failed to load card-back texture ${url}`, err);
    created.texture = kind === 'mask' && canDecodeUnpremultiplied() ? loadMaskBitmap(url, done, fail) : loadImage(url, done, fail);
    configure(created.texture, kind);
    entry = created;
    entries.set(key, entry);
  }
  const e = entry;
  e.refs += 1;
  if (e.disposeTimer) {
    clearTimeout(e.disposeTimer);
    e.disposeTimer = null;
  }
  let released = false;
  return {
    get texture() {
      return e.texture;
    },
    get loaded() {
      return e.loaded;
    },
    onLoad(cb) {
      if (e.loaded) cb(e.texture);
      else e.listeners.add(cb);
    },
    release() {
      if (released) return;
      released = true;
      e.refs -= 1;
      if (e.refs > 0) return;
      e.disposeTimer = setTimeout(() => {
        if (e.refs > 0 || entries.get(key) !== e) return;
        e.texture.dispose();
        const img: unknown = e.texture.image;
        if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) img.close();
        entries.delete(key);
      }, DISPOSE_DELAY_MS);
    },
  };
}

export function acquireNoise(): TextureHandle {
  return acquireTexture(noiseUrl, 'noise');
}

let placeholder: DataTexture | null = null;

/** 1×1 Void Indigo texel shown until the painting arrives (never a black flash). */
export function placeholderTexture(): DataTexture {
  if (placeholder) return placeholder;
  placeholder = new DataTexture(new Uint8Array([28, 22, 70, 255]), 1, 1, RGBAFormat);
  placeholder.colorSpace = SRGBColorSpace;
  placeholder.needsUpdate = true;
  return placeholder;
}

let blankMask: DataTexture | null = null;

/** All-zero mask used until the real one arrives (no glow, no window). */
export function blankMaskTexture(): DataTexture {
  if (blankMask) return blankMask;
  blankMask = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
  blankMask.needsUpdate = true;
  return blankMask;
}

/** Stats for the dev gallery. */
export function cardBackTextureStats(): { textures: number; loaded: number } {
  let loaded = 0;
  for (const e of entries.values()) if (e.loaded) loaded += 1;
  return { textures: entries.size, loaded };
}
