import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useQuality } from '../quality/qualityStore';
import { useSettings } from '../settings/settingsStore';
import { useApplySettings } from './useApplySettings';

describe('useApplySettings', () => {
  afterEach(() => {
    act(() => useSettings.getState().update({ quality: 'auto', autoTierFloor: null }));
  });

  it('applies the quality setting to the quality store, also after a change', () => {
    act(() => useSettings.getState().update({ quality: 'low', autoTierFloor: null }));
    const { unmount } = renderHook(() => useApplySettings());
    expect(useQuality.getState().tier).toBe('low');

    act(() => useSettings.getState().update({ quality: 'high' }));
    expect(useQuality.getState().tier).toBe('high');
    unmount();
  });
});
