// @vitest-environment node
import { DataTexture, Object3D, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerAnchor } from '../../scene/anchors/anchors';
import { registerEffects } from '../registry';
import type { EffectDescriptor } from '../types';
import { VfxRuntime, type VfxSettings } from './VfxRuntime';
import type { VfxTextures } from './textures/vfxTextures';

const tex = (): DataTexture => new DataTexture(new Uint8Array(4), 1, 1);
const textures: VfxTextures = { sprites: tex(), noise: tex(), ramps: tex() };
const settings: VfxSettings = { tier: 'high', particleBudget: 2000, maxEffects: 16, reducedMotion: false, colorBlind: false };

function anchorAt(key: string, x: number, z: number): () => void {
  const o = new Object3D();
  o.position.set(x, 0, z);
  o.updateMatrixWorld();
  return registerAnchor(key, o);
}

const offs: Array<() => void> = [];
afterEach(() => {
  while (offs.length) offs.pop()?.();
});

describe('VfxRuntime', () => {
  it('fires `when` layers only for targets with a matching outcome', () => {
    const fired: string[] = [];
    const runtime = new VfxRuntime(textures, settings, { sound: (id) => fired.push(id) });
    const nova: EffectDescriptor = {
      id: 'test.nova',
      element: 'holy',
      impactAt: 0,
      duration: 0.5,
      layers: [
        { kind: 'sound', at: 0, id: 'hurt', on: 'allTargets', when: ['damage', 'lethal'] },
        { kind: 'sound', at: 0, id: 'mend', on: 'allTargets', when: ['heal'] },
        { kind: 'sound', at: 0, id: 'any-lethal', when: ['lethal'] },
      ],
    } as unknown as EffectDescriptor;
    offs.push(anchorAt('unit:1', 0, 1), anchorAt('unit:2', 2, 1), anchorAt('unit:3', 4, -1));
    runtime.play({
      effect: nova,
      targets: [
        { kind: 'unit', side: 'opponent', id: '1' },
        { kind: 'unit', side: 'self', id: '2' },
        { kind: 'unit', side: 'opponent', id: '3' },
      ],
      outcomes: ['damage', 'heal', 'lethal'],
    });
    expect(fired.filter((s) => s === 'hurt')).toHaveLength(2);
    expect(fired.filter((s) => s === 'mend')).toHaveLength(1);
    expect(fired.filter((s) => s === 'any-lethal')).toHaveLength(1);
    runtime.dispose();
  });

  it('skips layers of the other targeting mode', () => {
    const fired: string[] = [];
    const runtime = new VfxRuntime(textures, settings, { sound: (id) => fired.push(id) });
    const fx = {
      id: 'test.mode',
      element: 'arcane',
      impactAt: 0,
      duration: 0.2,
      layers: [
        { kind: 'sound', at: 0, id: 'dice', mode: 'random' },
        { kind: 'sound', at: 0, id: 'aim', mode: 'chosen' },
        { kind: 'sound', at: 0, id: 'always' },
      ],
    } as unknown as EffectDescriptor;
    runtime.play({ effect: fx, targetMode: 'random' });
    expect(fired).toEqual(['dice', 'always']);
    fired.length = 0;
    runtime.play({ effect: fx });
    expect(fired.sort()).toEqual(['aim', 'always', 'dice']);
    runtime.dispose();
  });

  it("anchors a spell's card source on the caster's hero", () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('hero:self', 0, 3.6), anchorAt('unit:9', 1.9, -1.35));
    const fx: EffectDescriptor = {
      id: 'test.cast',
      element: 'fire',
      impactAt: 0.3,
      duration: 0.6,
      layers: [{ kind: 'castCircle', at: 0, on: 'source', duration: 0.5 }],
    };
    runtime.play({ effect: fx, source: { kind: 'card', side: 'self', id: '77' }, targets: [{ kind: 'unit', side: 'opponent', id: '9' }] });
    expect(runtime.quads.activeCount).toBe(1);
    runtime.dispose();
  });

  it('bursts a dead unit once even when its death effect also has a shatter layer', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    const burst = vi.spyOn(runtime, 'burstShatter');
    offs.push(anchorAt('unit:5', 0, -1.35));
    registerEffects([{ id: 'test.death', element: 'arcane', impactAt: 0.3, duration: 1, layers: [{ kind: 'shatter', at: 0, on: 'target' }] } as EffectDescriptor]);
    const unit = { kind: 'unit', side: 'opponent', id: '5' } as const;
    runtime.onUnitDie(unit, 0.2, 1);
    runtime.play({ effect: 'test.death', targets: [unit] });
    for (let i = 0; i < 120; i += 1) runtime.update(1 / 60);
    expect(burst).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it('pops numbers at an entity and ignores unknown anchors', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    const spawn = vi.spyOn(runtime.numbers, 'spawn');
    offs.push(anchorAt('unit:4', 0, 1));
    runtime.number({ kind: 'unit', side: 'self', id: '4' }, -6, 'damage');
    runtime.number({ kind: 'unit', side: 'self', id: '404' }, -6, 'damage');
    expect(spawn).toHaveBeenCalledTimes(1);
    expect((spawn.mock.calls[0][0] as Vector3).y).toBeGreaterThan(0.3);
    runtime.dispose();
  });
});
