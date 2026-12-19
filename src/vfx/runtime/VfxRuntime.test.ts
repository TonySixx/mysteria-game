// @vitest-environment node
import { DataTexture, Object3D, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerAnchor } from '../../scene/anchors/anchors';
import { pieceTilt, rowScale, rowZ, slotX, unitPosition } from '../../scene/layout/boardLayout';
import { registerEffects } from '../registry';
import type { EffectDescriptor } from '../types';
import { AnchorResolver, ENTITY_HIT_HEIGHT, GROUND_Y } from './core/anchors';
import { linearColor } from './core/colors';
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

  it('emits effect sounds once per play, positioned, with a capped burst for staggered targets', () => {
    const sounds: Array<[string, string | null]> = [];
    const runtime = new VfxRuntime(textures, settings, { sound: (id, at) => sounds.push([id, at ? `${at.kind}:${at.side}` : null]) });
    const keys = Array.from({ length: 16 }, (_, i) => `unit:${i}`);
    for (const [i, key] of keys.entries()) offs.push(anchorAt(key, i - 8, -1.35));
    const nova: EffectDescriptor = {
      id: 'test.sound.nova',
      element: 'holy',
      impactAt: 0.2,
      duration: 2,
      layers: [{ kind: 'flash', at: 0.2, on: 'allTargets', stagger: 0.05 }],
      sound: { start: 'cast', impact: 'hit' },
    };
    const targets = keys.map((_, i) => ({ kind: 'unit', side: 'opponent', id: String(i) }) as const);
    runtime.play({ effect: nova, source: { kind: 'hero', side: 'self' }, targets });
    for (let i = 0; i < 120; i += 1) runtime.update(1 / 60);
    expect(sounds.filter(([id]) => id === 'cast')).toEqual([['cast', 'hero:self']]);
    const hits = sounds.filter(([id]) => id === 'hit');
    expect(hits.length).toBeGreaterThan(1);
    expect(hits.length).toBeLessThanOrEqual(4);
    sounds.length = 0;
    runtime.play({ effect: nova, targets, silent: true });
    for (let i = 0; i < 120; i += 1) runtime.update(1 / 60);
    expect(sounds).toEqual([]);
    runtime.dispose();
  });

  it('starts a loop sound once and stops it when the loop is stopped', () => {
    const events: string[] = [];
    const runtime = new VfxRuntime(textures, settings, {
      loopStart: (key, id) => events.push(`start ${id} ${key}`),
      loopStop: (key) => events.push(`stop ${key}`),
    });
    const aura: EffectDescriptor = { id: 'test.aura', element: 'holy', impactAt: 0, duration: 1, loop: { period: 1 }, layers: [{ kind: 'light', at: 0, on: 'boardCenter', duration: 0.9 }], sound: { loop: 'hum' } };
    const id = runtime.play({ effect: aura });
    for (let i = 0; i < 200; i += 1) runtime.update(1 / 60);
    expect(events).toHaveLength(1);
    runtime.stop(id);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatch(/^start hum \d+:loop:0$/);
    expect(events[1]).toBe(`stop ${events[0].split(' ')[2]}`);
    runtime.dispose();
  });

  it('runs a travel loop per projectile (max 3) from source to target and stops it on landing', () => {
    const events: string[] = [];
    const runtime = new VfxRuntime(textures, settings, {
      loopStart: (_key, id, from, to, travel) => events.push(`start ${id} ${from?.kind}>${to?.kind} ${travel.toFixed(2)}`),
      loopStop: (key) => events.push(`stop ${key}`),
    });
    offs.push(anchorAt('hero:self', 0, 3.6), anchorAt('unit:m', 0, -1.35));
    const missiles: EffectDescriptor = {
      id: 'test.missiles',
      element: 'arcane',
      impactAt: 0.5,
      duration: 1.5,
      layers: [{ kind: 'projectile', at: 0, from: 'source', to: 'target', travel: 0.5, arc: 1, model: 'orb', stagger: 0.1 }, { kind: 'projectile', at: 0.05, from: 'source', to: 'target', travel: 0.5, arc: 1, model: 'orb' }, { kind: 'projectile', at: 0.1, from: 'source', to: 'target', travel: 0.5, arc: 1, model: 'orb' }, { kind: 'projectile', at: 0.15, from: 'source', to: 'target', travel: 0.5, arc: 1, model: 'orb' }],
      sound: { travel: 'spell.arcane.travel' },
    };
    runtime.play({ effect: missiles, source: { kind: 'hero', side: 'self' }, targets: [{ kind: 'unit', side: 'opponent', id: 'm' }], rate: 2 });
    for (let i = 0; i < 6; i += 1) runtime.update(1 / 60);
    expect(events.filter((e) => e.startsWith('start'))).toEqual(Array(3).fill('start spell.arcane.travel hero>unit 0.25'));
    for (let i = 0; i < 60; i += 1) runtime.update(1 / 60);
    expect(events.filter((e) => e.startsWith('stop'))).toHaveLength(3);
    runtime.dispose();
  });

  it('fans out projectiles from all targets (drain)', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('hero:self', 0, 3.6), anchorAt('unit:a', -2, -1.35), anchorAt('unit:b', 0, -1.35), anchorAt('unit:c', 2, -1.35));
    const drain: EffectDescriptor = {
      id: 'test.drain',
      element: 'shadow',
      impactAt: 0.6,
      duration: 1,
      layers: [{ kind: 'projectile', at: 0, from: 'allTargets', to: 'source', travel: 0.5, arc: 1, model: 'skull' }],
    };
    runtime.play({ effect: drain, source: { kind: 'hero', side: 'self' }, targets: ['a', 'b', 'c'].map((id) => ({ kind: 'unit', side: 'opponent', id }) as const) });
    expect(runtime.projectiles.active).toBe(3);
    runtime.dispose();
  });

  it('anchors a unit that already left the board at its last slot (meta.ghosts) before its hero', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('hero:opponent', 0, -3.6));
    const ghostFx: EffectDescriptor = { id: 'test.ghost', element: 'fire', impactAt: 0, duration: 0.5, layers: [{ kind: 'flash', at: 0, on: 'target' }] };
    runtime.play({ effect: ghostFx, targets: [{ kind: 'unit', side: 'opponent', id: 'gone' }], ghosts: { gone: { side: 'opponent', index: 0, count: 3 } } });
    runtime.update(1 / 60);
    const [x, , z] = unitPosition('opponent', 0, 3);
    const quads = (runtime as unknown as { quads: { items: { active: boolean; u: { uCenter: { value: Vector3 } } }[] } }).quads.items.filter((q) => q.active);
    expect(quads).toHaveLength(1);
    expect(quads[0].u.uCenter.value.x).toBeCloseTo(x);
    expect(quads[0].u.uCenter.value.z).toBeCloseTo(z);
    runtime.dispose();
  });

  it('places ghosts and row fallbacks on the per-side layout (asymmetric rows, crowded-row scale)', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    const fx: EffectDescriptor = { id: 'test.ghost7', element: 'fire', impactAt: 0, duration: 0.5, layers: [{ kind: 'flash', at: 0, on: 'target' }] };
    runtime.play({ effect: fx, targets: [{ kind: 'unit', side: 'opponent', id: 'g7' }], ghosts: { g7: { side: 'opponent', index: 6, count: 7 } } });
    runtime.update(1 / 60);
    const quads = (runtime as unknown as { quads: { items: { active: boolean; u: { uCenter: { value: Vector3 } } }[] } }).quads.items.filter((q) => q.active);
    expect(quads).toHaveLength(1);
    const c = quads[0].u.uCenter.value;
    expect(c.x).toBeCloseTo(slotX(6, 7, 'opponent'));
    expect(c.z).toBeCloseTo(rowZ('opponent'));
    expect(c.y).toBeCloseTo(ENTITY_HIT_HEIGHT.unit * rowScale(7));
    const row = new AnchorResolver(() => false);
    expect(row.side('opponent', new Vector3()).z).toBeCloseTo(rowZ('opponent'));
    expect(row.side('self', new Vector3()).z).toBeCloseTo(rowZ('self'));
    runtime.dispose();
  });

  it('aim.show: draws a side-coloured ribbon in, follows its ends, clears it and frees its quads', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('hero:opponent', 0, -3.6));
    offs.push(anchorAt('unit:t', 1.9, 1.84));
    type Aim = { active: boolean; ribbon: { mesh: { visible: boolean }; u: { uHead: { value: number }; uTail: { value: number }; uP3: { value: Vector3 }; uColor: { value: { r: number; g: number; b: number } } } }; head: unknown };
    const aims = (runtime as unknown as { aims: Aim[] }).aims;
    const quads = (runtime as unknown as { quads: { items: { active: boolean }[] } }).quads.items;
    runtime.aim({ kind: 'hero', side: 'opponent' }, { kind: 'unit', side: 'self', id: 't' }, 1.2, 'chosen');
    const a = aims.find((x) => x.active);
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.ribbon.mesh.visible).toBe(true);
    expect(a.ribbon.u.uP3.value.x).toBeCloseTo(1.9);
    expect(a.ribbon.u.uP3.value.y).toBeCloseTo(ENTITY_HIT_HEIGHT.unit);
    const magenta = linearColor('#E83FCB');
    expect(a.ribbon.u.uColor.value.r).toBeCloseTo(magenta.r);
    expect(quads.filter((q) => q.active)).toHaveLength(2); // head glow + target sigil
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds - 1e-6; t += 0.05) runtime.update(0.05);
    };
    run(0.1);
    expect(a.ribbon.u.uHead.value).toBeGreaterThan(0);
    expect(a.ribbon.u.uHead.value).toBeLessThan(1);
    run(0.3);
    expect(a.ribbon.u.uHead.value).toBe(1);
    expect(a.ribbon.u.uTail.value).toBe(0);
    run(0.6);
    expect(a.ribbon.u.uTail.value).toBeGreaterThan(0);
    run(1);
    expect(a.active).toBe(false);
    expect(a.ribbon.mesh.visible).toBe(false);
    expect(quads.filter((q) => q.active)).toHaveLength(0);
    // Newer ribbons draw over older ones where they cross (stable order by spawn).
    offs.push(anchorAt('hero:self', 0, 3.6));
    runtime.aim({ kind: 'hero', side: 'self' }, { kind: 'hero', side: 'opponent' }, 3, 'chosen');
    runtime.aim({ kind: 'hero', side: 'opponent' }, { kind: 'hero', side: 'self' }, 3, 'chosen');
    const live = aims.filter((x) => x.active) as unknown as Array<{ seq: number; ribbon: { mesh: { renderOrder: number } } }>;
    expect(live).toHaveLength(2);
    live.sort((p, q) => p.seq - q.seq);
    expect(live[1].ribbon.mesh.renderOrder).toBeGreaterThan(live[0].ribbon.mesh.renderOrder);
    runtime.clear();
    // Random targets are gold; more aims than ribbons replace the oldest.
    for (let i = 0; i < 4; i += 1) runtime.aim({ kind: 'hero', side: 'self' }, { kind: 'hero', side: 'opponent' }, 1, 'random');
    expect(aims.filter((x) => x.active)).toHaveLength(3);
    const gold = linearColor('#FFC93C');
    expect(aims[0].ribbon.u.uColor.value.g).toBeCloseTo(gold.g);
    runtime.clear();
    expect(aims.filter((x) => x.active)).toHaveLength(0);
    runtime.dispose();
  });

  it('bursts a dying board token from its tilted pose (pieceTilt), half the tilt on portrait', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('unit:d', 1, 1.84));
    const burst = vi.spyOn(runtime.shards, 'burst');
    const tilt = pieceTilt('token', 'self', 'landscape');
    runtime.onUnitDie({ kind: 'unit', side: 'self', id: 'd' }, 0.1);
    for (let i = 0; i < 10; i += 1) runtime.update(0.05);
    expect(burst).toHaveBeenCalledTimes(1);
    const [at, , , orientation] = burst.mock.calls[0];
    expect(at.y).toBeCloseTo(GROUND_Y + tilt.lift);
    expect(orientation).toBeTruthy();
    expect(2 * Math.acos(Math.min(1, Math.abs(orientation?.w ?? 1)))).toBeCloseTo(tilt.angle);
    runtime.setLayoutProfile('portrait');
    offs.push(anchorAt('unit:e', -1, 1.84));
    runtime.onUnitDie({ kind: 'unit', side: 'self', id: 'e' }, 0.1);
    for (let i = 0; i < 10; i += 1) runtime.update(0.05);
    const portrait = burst.mock.calls[1][3];
    expect(2 * Math.acos(Math.min(1, Math.abs(portrait?.w ?? 1)))).toBeCloseTo(pieceTilt('token', 'self', 'portrait').angle);
    runtime.dispose();
  });

  it('shows no number for a hit of 0 (the shield pop is the feedback), but still shows MISS', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('unit:z', 0, -1.35));
    const spawn = vi.spyOn(runtime.numbers, 'spawn');
    const target = { kind: 'unit', side: 'opponent', id: 'z' } as const;
    runtime.number(target, 0, 'damage');
    runtime.number(target, -0.2, 'damage');
    expect(spawn).not.toHaveBeenCalled();
    runtime.number(target, 0, 'damage', 1, 'miss');
    runtime.number(target, 3, 'damage');
    runtime.update(0.1);
    expect(spawn).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it('pops damage / heal numbers a beat after the impact, up and to the side; miss and mana at once', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('unit:n', 0.5, 1));
    const spawn = vi.spyOn(runtime.numbers, 'spawn');
    const target = { kind: 'unit', side: 'self', id: 'n' } as const;
    runtime.number(target, -6, 'damage');
    expect(spawn).not.toHaveBeenCalled();
    runtime.update(0.05);
    expect(spawn).not.toHaveBeenCalled();
    runtime.update(0.05);
    expect(spawn).toHaveBeenCalledTimes(1);
    const first = (spawn.mock.calls[0][0] as Vector3).clone();
    expect(first.x).toBeCloseTo(0.5 - 0.45, 5);
    expect(first.y).toBeGreaterThan(0.5);
    // A second number on the same target within 0.35 s takes the other side.
    runtime.number(target, 4, 'heal');
    runtime.update(0.1);
    expect((spawn.mock.calls[1][0] as Vector3).x).toBeCloseTo(0.5 + 0.45, 5);
    // Faster playback shortens the beat.
    runtime.number(target, -2, 'damage', 2);
    runtime.update(0.05);
    expect(spawn).toHaveBeenCalledTimes(3);
    // MISS and mana are not delayed.
    runtime.number(target, 0, 'damage', 1, 'miss');
    runtime.number({ kind: 'hero', side: 'self' }, 2, 'mana');
    expect(spawn.mock.calls.length).toBeGreaterThanOrEqual(4);
    runtime.dispose();
  });

  it('drops delayed numbers on clear', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('unit:c', 0, 1));
    const spawn = vi.spyOn(runtime.numbers, 'spawn');
    runtime.number({ kind: 'unit', side: 'self', id: 'c' }, -3, 'damage');
    runtime.clear();
    runtime.update(0.2);
    expect(spawn).not.toHaveBeenCalled();
    runtime.dispose();
  });

  it("keeps one effect's own stacked flashes at full opacity, dims another effect's flash on the same hit", () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('unit:f', 0, 1));
    const layers = [
      { kind: 'flash' as const, at: 0, on: 'target' as const, style: 'starburst' as const, size: 1.4, duration: 0.2 },
      { kind: 'flash' as const, at: 0, on: 'target' as const, style: 'starburst' as const, size: 0.8, duration: 0.15 },
      { kind: 'flash' as const, at: 0, on: 'target' as const, style: 'rays' as const, size: 1.6, duration: 0.2 },
    ];
    registerEffects([
      { id: 'test.layered', element: 'fire', impactAt: 0, duration: 0.3, layers },
      { id: 'test.other', element: 'fire', impactAt: 0, duration: 0.3, layers: [layers[0]] },
    ]);
    const quads = (runtime as unknown as { quads: { acquire: (...a: unknown[]) => { u: { uOpacity: { value: number } } } | null } }).quads;
    const acquired: Array<{ u: { uOpacity: { value: number } } }> = [];
    const orig = quads.acquire.bind(quads);
    quads.acquire = (...a: unknown[]) => {
      const q = orig(...a);
      if (q && (a[0] === 'starburst' || a[0] === 'rays')) acquired.push(q);
      return q;
    };
    const target = { kind: 'unit', side: 'self', id: 'f' } as const;
    runtime.play({ effect: 'test.layered', targets: [target] });
    runtime.update(0.01);
    expect(acquired.map((q) => q.u.uOpacity.value)).toEqual([1, 1, 1]);
    runtime.play({ effect: 'test.other', targets: [target] });
    runtime.update(0.01);
    expect(acquired[3].u.uOpacity.value).toBeCloseTo(0.45, 5);
    runtime.dispose();
  });

  it('draws one bounded low-tier glow card per hit: inked shapes stay tight, a hit\'s later flashes add little', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    runtime.setBloom(false);
    offs.push(anchorAt('unit:g', 0, 1));
    registerEffects([
      {
        id: 'test.lowGlow',
        element: 'fire',
        impactAt: 0,
        duration: 0.3,
        layers: [
          { kind: 'flash', at: 0, on: 'target', style: 'starburst', size: 1.4, duration: 0.2 },
          { kind: 'flash', at: 0, on: 'target', style: 'rays', size: 1.6, duration: 0.2 },
        ],
      },
    ]);
    const spawn = vi.spyOn(runtime.glow, 'spawn');
    runtime.play({ effect: 'test.lowGlow', targets: [{ kind: 'unit', side: 'self', id: 'g' }] });
    runtime.update(0.01);
    expect(spawn).toHaveBeenCalledTimes(2);
    for (const call of spawn.mock.calls) expect(call[1]).toBeLessThanOrEqual(1.2);
    expect(spawn.mock.calls[0][4]).toBeCloseTo(0.55, 5);
    expect(spawn.mock.calls[1][4]).toBeCloseTo(0.55 * 0.45, 5);
    runtime.dispose();
  });

  it("resolves 'opposingHero' to the hero across from the source", () => {
    const runtime = new VfxRuntime(textures, settings, {});
    offs.push(anchorAt('hero:self', 0, 3));
    offs.push(anchorAt('hero:opponent', 0, -3));
    registerEffects([{ id: 'test.opposing', element: 'shadow', impactAt: 0, duration: 0.3, layers: [{ kind: 'burst', at: 0, on: 'opposingHero', particles: 'sparks', count: 4 }] }]);
    const spawn = vi.spyOn(runtime.particles, 'spawn');
    runtime.play({ effect: 'test.opposing', source: { kind: 'hero', side: 'self' }, targets: [] });
    runtime.update(0.02);
    expect(spawn).toHaveBeenCalled();
    expect(spawn.mock.calls[0][0].z).toBeLessThan(-2);
    spawn.mockClear();
    runtime.play({ effect: 'test.opposing', source: { kind: 'hero', side: 'opponent' }, targets: [] });
    runtime.update(0.02);
    expect(spawn.mock.calls[0][0].z).toBeGreaterThan(2);
    runtime.dispose();
  });

  it('pops numbers at an entity and ignores unknown anchors', () => {
    const runtime = new VfxRuntime(textures, settings, {});
    const spawn = vi.spyOn(runtime.numbers, 'spawn');
    offs.push(anchorAt('unit:4', 0, 1));
    runtime.number({ kind: 'unit', side: 'self', id: '4' }, -6, 'damage');
    runtime.number({ kind: 'unit', side: 'self', id: '404' }, -6, 'damage');
    runtime.update(0.1);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect((spawn.mock.calls[0][0] as Vector3).y).toBeGreaterThan(0.3);
    runtime.dispose();
  });
});
