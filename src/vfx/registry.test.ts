// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GALLERY_EFFECTS } from '../dev/vfx/showcase';
import { findCycle, getEffect, MAX_LAYERS, registerEffects, registryIssues, validateEffect } from './registry';
import type { EffectDescriptor } from './types';

registerEffects(GALLERY_EFFECTS, false);

const base: EffectDescriptor = { id: 'test.ok', element: 'fire', impactAt: 0.2, duration: 1, layers: [{ kind: 'flash', at: 0.2, on: 'target' }] };

describe('effect registry', () => {
  it('discovers the effect files and every registered effect validates against the whole registry', () => {
    expect(getEffect('impact.melee')).toBeDefined();
    expect(registryIssues()).toEqual([]);
  });

  it('flags broken descriptors', () => {
    expect(validateEffect(base)).toEqual([]);
    expect(validateEffect({ ...base, duration: 0 })).toContain('duration must be > 0');
    expect(validateEffect({ ...base, impactAt: 2 }).join()).toMatch(/after duration/);
    expect(validateEffect({ ...base, id: 'Bad Id' }).join()).toMatch(/dotted/);
    expect(validateEffect({ ...base, layers: [{ kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 5000 }] }).join()).toMatch(/cap/);
    expect(validateEffect({ ...base, layers: Array.from({ length: MAX_LAYERS + 1 }, () => ({ kind: 'flash' as const, at: 0, on: 'target' as const })) }).join()).toMatch(/layers/);
    const known = new Set(['test.ok']);
    expect(validateEffect({ ...base, layers: [{ kind: 'effect', at: 0, effect: 'nope.missing' }] }, known).join()).toMatch(/unknown effect/);
    expect(
      validateEffect({ ...base, layers: [{ kind: 'projectile', at: 0, from: 'source', to: 'target', travel: 0.3, arc: 1, model: 'orb', impact: 'test.ok' }] }, known).join(),
    ).toMatch(/own effect/);
  });

  it('detects composition cycles through effects and projectile impacts', () => {
    registerEffects(
      [
        { id: 'test.cycle.a', element: 'arcane', impactAt: 0, duration: 1, layers: [{ kind: 'effect', at: 0, effect: 'test.cycle.b' }] },
        { id: 'test.cycle.b', element: 'arcane', impactAt: 0, duration: 1, layers: [{ kind: 'projectile', at: 0, from: 'source', to: 'target', travel: 0.2, arc: 1, model: 'orb', impact: 'test.cycle.a' }] },
      ],
      false,
    );
    expect(findCycle('test.cycle.a')).toEqual(['test.cycle.a', 'test.cycle.b', 'test.cycle.a']);
    expect(findCycle('impact.melee')).toBeNull();
  });
});
