import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { downscaleTexture, fitSize } from './downscaleTexture';

describe('downscaleTexture', () => {
  it('fits the long side, keeps the aspect, never upscales', () => {
    expect(fitSize(666, 1024, 512)).toEqual({ width: 333, height: 512 });
    expect(fitSize(1024, 400, 512)).toEqual({ width: 512, height: 200 });
    expect(fitSize(300, 200, 512)).toEqual({ width: 300, height: 200 });
  });

  it('returns the source when it is already small or has no image', () => {
    const empty = new Texture();
    expect(downscaleTexture(empty, 512)).toBe(empty);
    const small = new Texture({ width: 256, height: 512 } as unknown as HTMLImageElement);
    expect(downscaleTexture(small, 512)).toBe(small);
  });
});
