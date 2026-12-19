import { afterEach, describe, expect, it } from 'vitest';
import { requestedDevTool, resolveAppVersion } from './featureFlag';

describe('feature flag', () => {
  afterEach(() => window.localStorage.clear());

  it('boots 2.0 by default', () => {
    expect(resolveAppVersion('')).toBe('v2');
    expect(resolveAppVersion('?step=new')).toBe('v2');
    expect(resolveAppVersion('?next=%2Fstore')).toBe('v2');
  });
  it('keeps ?v2=1 working', () => {
    expect(resolveAppVersion('?v2=1')).toBe('v2');
    expect(resolveAppVersion('?v2=1&dev=ui')).toBe('v2');
  });
  it('?v2=0 opens the legacy app for that load only', () => {
    expect(resolveAppVersion('?v2=0')).toBe('legacy');
    expect(resolveAppVersion('?foo=1&v2=0')).toBe('legacy');
    expect(resolveAppVersion('')).toBe('v2');
    expect(window.localStorage.length).toBe(0);
  });
  it('ignores a choice remembered by the preview builds', () => {
    window.localStorage.setItem('mysteria.v2', '1');
    expect(resolveAppVersion('')).toBe('v2');
    window.localStorage.removeItem('mysteria.v2');
    expect(resolveAppVersion('?v2=yes')).toBe('v2');
  });
  it('reads the requested dev tool name', () => {
    expect(requestedDevTool('?dev=playground')).toBe('playground');
    expect(requestedDevTool('?v2=1&dev=models')).toBe('models');
    expect(requestedDevTool('?v2=1')).toBeNull();
    expect(requestedDevTool('?dev=../etc')).toBeNull();
    expect(requestedDevTool('?dev=Upper')).toBeNull();
  });
});
