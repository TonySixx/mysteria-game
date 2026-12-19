import { afterEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, type Mesh, type Object3D, type ShaderMaterial } from 'three';
import { log } from '../../core/log';
import { cardBackMaterialStats, prewarmCardBacks, retainCardBackMaterial, type CardBackCompiler } from './cardBackMaterial';
import { getCardBack } from './registry';
import { cardBackTextureStats } from './textures';
import vertexShader from './shaders/cardBack.vert.glsl?raw';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('card-back UV convention', () => {
  it('flips V exactly once in the vertex shader (glTF UV0 of card__back / deck__back → v grows up)', () => {
    const code = vertexShader.replace(/\/\/.*$/gm, '');
    expect(code).toMatch(/vUv\s*=\s*vec2\(\s*uv\.x\s*,\s*1\.0\s*-\s*uv\.y\s*\)\s*;/);
    expect(code.match(/vUv\s*=/g)).toHaveLength(1);
  });
});

describe('unknown card backs', () => {
  it('warns once per unknown reference and falls back silently for null/undefined', () => {
    const warn = vi.spyOn(log, 'warnOnce').mockImplementation(() => {});
    expect(getCardBack('no-such-back').slug).toBe('sanctum-seal');
    expect(getCardBack({ id: 999 }).slug).toBe('sanctum-seal');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toBe('cardBacks');
    expect(String(warn.mock.calls[0][2])).toContain('no-such-back');
    warn.mockClear();
    getCardBack(null);
    getCardBack(undefined);
    getCardBack('crown-of-the-sanctum');
    getCardBack(7);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('material and texture lifetime', () => {
  it('disposes the shared material and its textures 4 s after the last release, not before', () => {
    vi.useFakeTimers();
    const before = cardBackMaterialStats().materials;
    const texturesBefore = cardBackTextureStats().textures;
    const a = retainCardBackMaterial('ley-line-conduit', { size: 1024 });
    const b = retainCardBackMaterial('ley-line-conduit', { size: 1024 });
    expect(b.material).toBe(a.material);
    expect(cardBackMaterialStats().materials).toBe(before + 1);
    expect(cardBackTextureStats().textures).toBeGreaterThan(texturesBefore);
    const dispose = vi.spyOn(a.material, 'dispose');

    a.release();
    a.release(); // a second release of the same handle is a no-op
    vi.advanceTimersByTime(10_000);
    expect(dispose).not.toHaveBeenCalled(); // b still holds it

    b.release();
    vi.advanceTimersByTime(3_999);
    expect(dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(cardBackMaterialStats().materials).toBe(before);
    // Textures run their own 4 s delay once the material lets go of them.
    vi.advanceTimersByTime(4_000);
    expect(cardBackTextureStats().textures).toBe(texturesBefore);
  });

  it('keeps the material when it is retained again within the delay', () => {
    vi.useFakeTimers();
    const a = retainCardBackMaterial('astral-astrolabe', { size: 1024 });
    const dispose = vi.spyOn(a.material, 'dispose');
    a.release();
    vi.advanceTimersByTime(2_000);
    const b = retainCardBackMaterial('astral-astrolabe', { size: 1024 });
    expect(b.material).toBe(a.material);
    vi.advanceTimersByTime(10_000);
    expect(dispose).not.toHaveBeenCalled();
    b.release();
    vi.advanceTimersByTime(4_000);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe('prewarmCardBacks', () => {
  it('compiles each distinct back (and the legendary aura) once and holds them until released', async () => {
    vi.useFakeTimers();
    let compiled: Object3D | null = null;
    const renderer: CardBackCompiler = {
      compileAsync: vi.fn(async (scene: Object3D) => {
        compiled = scene;
      }),
    };
    const release = await prewarmCardBacks(renderer, new PerspectiveCamera(), ['crown-of-the-sanctum', 9, 'phoenix-pyre']);
    expect(renderer.compileAsync).toHaveBeenCalledTimes(1);
    const materials = (compiled as unknown as Object3D).children.map((c) => (c as Mesh).material as ShaderMaterial);
    expect(materials).toHaveLength(3); // crown back + crown aura + phoenix back
    expect(new Set(materials.map((m) => m.uuid)).size).toBe(3);
    const inUse = cardBackMaterialStats().inUse;
    expect(inUse).toBeGreaterThanOrEqual(2);
    release();
    release();
    expect(cardBackMaterialStats().inUse).toBe(inUse - 2);
    vi.advanceTimersByTime(8_000);
  });
});
