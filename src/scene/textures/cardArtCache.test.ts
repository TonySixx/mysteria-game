import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { CardArtCache, textureBytes, type TextureLoaderLike } from './cardArtCache';

function fakeLoader() {
  const pending = new Map<string, (t: Texture) => void>();
  const loader: TextureLoaderLike = {
    load(url, onLoad) {
      pending.set(url, onLoad);
      return new Texture();
    },
  };
  const finish = (url: string) => {
    const t = new Texture();
    t.image = { width: 512, height: 512 };
    let disposed = false;
    t.dispose = () => {
      disposed = true;
    };
    pending.get(url)?.(t);
    return { texture: t, isDisposed: () => disposed };
  };
  return { loader, finish, pending };
}

const resolveUrl = (key: string) => (key === 'missing' ? undefined : `/art/${key}.webp`);
let time = 0;
const now = () => ++time;

describe('card art cache', () => {
  it('shares one texture between holders and notifies when it loads', () => {
    const { loader, finish, pending } = fakeLoader();
    const cache = new CardArtCache({ loader, budgetBytes: 1e9, resolveUrl, now });
    let calls = 0;
    const a = cache.acquire('fireball', 512, () => calls++);
    const b = cache.acquire('fireball', 512);
    expect(pending.size).toBe(1);
    expect(a.texture).toBeNull();
    const { texture } = finish('/art/fireball.webp');
    expect(calls).toBe(1);
    expect(a.texture).toBe(texture);
    expect(b.texture).toBe(texture);
    expect(cache.stats.inUse).toBe(1);
  });

  it('evicts least recently used idle textures over budget, never in-use ones', () => {
    const { loader, finish } = fakeLoader();
    const cache = new CardArtCache({ loader, budgetBytes: textureBytes(512, 512) * 2, resolveUrl, now });
    const handles = ['a', 'b', 'c'].map((k) => cache.acquire(k, 512));
    const loaded = ['a', 'b', 'c'].map((k) => finish(`/art/${k}.webp`));
    expect(cache.stats.entries).toBe(3); // all in use: over budget but nothing to evict
    handles[0].release();
    expect(loaded[0].isDisposed()).toBe(true);
    expect(cache.stats.entries).toBe(2);
    handles[1].release();
    expect(loaded[1].isDisposed()).toBe(false); // back within budget
  });

  it('missing art returns an empty handle', () => {
    const { loader } = fakeLoader();
    const cache = new CardArtCache({ loader, budgetBytes: 1e9, resolveUrl, now });
    const h = cache.acquire('missing', 512);
    expect(h.texture).toBeNull();
    h.release();
    expect(cache.stats.entries).toBe(0);
  });
});
