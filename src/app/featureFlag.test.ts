import { describe, expect, it } from 'vitest';
import { V2_STORAGE_KEY, requestedDevTool, resolveAppVersion } from './featureFlag';

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  };
}

describe('feature flag', () => {
  it('defaults to legacy', () => {
    expect(resolveAppVersion('', () => memory(), undefined, true)).toBe('legacy');
  });
  it('?v2=1 switches and is sticky, ?v2=0 forgets', () => {
    const storage = memory();
    expect(resolveAppVersion('?v2=1', () => storage, undefined, true)).toBe('v2');
    expect(storage.map.get(V2_STORAGE_KEY)).toBe('1');
    expect(resolveAppVersion('', () => storage, undefined, true)).toBe('v2');
    expect(resolveAppVersion('?v2=0', () => storage, undefined, true)).toBe('legacy');
    expect(resolveAppVersion('', () => storage, undefined, true)).toBe('legacy');
  });
  it('build default flips it; ?v2=0 still opts out', () => {
    expect(resolveAppVersion('', () => memory(), 'v2', false)).toBe('v2');
    expect(resolveAppVersion('?v2=0', () => memory(), 'v2', false)).toBe('legacy');
  });
  it('ignores ?v2=1 and clears the remembered choice where 2.0 may not be previewed (F2)', () => {
    const storage = memory();
    storage.setItem(V2_STORAGE_KEY, '1');
    expect(resolveAppVersion('', () => storage, undefined, false)).toBe('legacy');
    expect(storage.map.has(V2_STORAGE_KEY)).toBe(false);
    expect(resolveAppVersion('?v2=1', () => storage, undefined, false)).toBe('legacy');
    expect(storage.map.has(V2_STORAGE_KEY)).toBe(false);
  });
  it('survives disabled storage', () => {
    const broken = () => {
      throw new Error('SecurityError');
    };
    expect(resolveAppVersion('?v2=1', broken, undefined, true)).toBe('v2');
    expect(resolveAppVersion('', broken, undefined, true)).toBe('legacy');
  });
  it('reads the requested dev tool name', () => {
    expect(requestedDevTool('?v2=1&dev=playground')).toBe('playground');
    expect(requestedDevTool('?v2=1&dev=models')).toBe('models');
    expect(requestedDevTool('?v2=1')).toBeNull();
    expect(requestedDevTool('?dev=../etc')).toBeNull();
    expect(requestedDevTool('?dev=Upper')).toBeNull();
  });
});
