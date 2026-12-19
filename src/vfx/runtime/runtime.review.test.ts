// @vitest-environment node
/**
 * Independent review harness of WP-VFX-CORE (review of merge c1784ee, adopted into the suite).
 * Uses the real VfxRuntime, pools and three.js objects (no WebGL context).
 *
 * Every `it` records a REVIEW line with the measured numbers (written to `$REVIEW_OUT` when that
 * is set); assertions encode the behaviour the contract (ARCHITECTURE §7/§8, WP-VFX-CORE
 * acceptance) asks for, so a failing assertion = a finding.
 */
import { appendFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { Texture, Vector3, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GALLERY_EFFECTS } from '../../dev/vfx/showcase';
import { heroRef, unitRef, type EntityRef } from '../../domain/entities';
import { TIER_SETTINGS } from '../../quality/tiers';
import { listEffects, registerEffects } from '../registry';
import { MAX_BURST } from './particles/emit';
import type { EffectDescriptor } from '../types';
import { AnchorResolver } from './core/anchors';
import { VfxRuntime, type VfxHost, type VfxSettings, type VfxTier } from './VfxRuntime';

const report: string[] = [];
const say = (s: string) => {
  report.push(s);
  if (process.env.REVIEW_OUT) appendFileSync(process.env.REVIEW_OUT, `REVIEW ${s}\n`);
};

// ---------------------------------------------------------------- fixtures

const positions = new Map<string, Vector3>();
for (let i = 0; i < 8; i += 1) {
  positions.set(`unit:s${i}`, new Vector3((i - 3.5) * 2, 0, 2.4));
  positions.set(`unit:o${i}`, new Vector3((i - 3.5) * 2, 0, -2.4));
}
positions.set('hero:self', new Vector3(0, 0, 6));
positions.set('hero:opponent', new Vector3(0, 0, -6));
const S = (i: number): EntityRef => unitRef('self', `s${i}`);
const O = (i: number): EntityRef => unitRef('opponent', `o${i}`);
const ALL16: EntityRef[] = [...Array.from({ length: 8 }, (_, i) => S(i)), ...Array.from({ length: 8 }, (_, i) => O(i))];

const anchors = () => new AnchorResolver((key, out) => {
  const p = positions.get(key);
  if (!p) return false;
  out.copy(p);
  return true;
});

const textures = () => ({ sprites: new Texture(), noise: new Texture(), ramps: new Texture() });

function makeRuntime(tier: VfxTier, host: VfxHost = {}, opts: Partial<VfxSettings> = {}): VfxRuntime {
  const t = TIER_SETTINGS[tier];
  return new VfxRuntime(textures(), { tier, particleBudget: t.particleBudget, maxEffects: t.maxEffects, reducedMotion: false, colorBlind: false, ...opts }, host, anchors());
}

function countObjects(root: Object3D): number {
  let n = 0;
  root.traverse(() => {
    n += 1;
  });
  return n;
}

const visibleStrips = (rt: VfxRuntime) => rt.strips.group.children.filter((c) => c.visible).length;

/** Records which quad modes are acquired at which simulated time. */
function traceQuads(rt: VfxRuntime, clock: { t: number }) {
  const log: { t: number; mode: string; order: number }[] = [];
  const orig = rt.quads.acquire.bind(rt.quads);
  rt.quads.acquire = (mode, orient, order) => {
    const q = orig(mode, orient, order);
    log.push({ t: clock.t, mode: q ? mode : `${mode}(EXHAUSTED)`, order: order ?? 50 });
    return q;
  };
  return log;
}

/** Live particle count (birth ≤ now < birth + life) read from the ring buffer. */
function liveParticles(rt: VfxRuntime): number {
  const p = rt.particles as unknown as { data: Float32Array; capacity: number; time: number };
  let n = 0;
  for (let i = 0; i < p.capacity; i += 1) {
    const birth = p.data[i * 36 + 3];
    const life = p.data[i * 36 + 7];
    if (life > 0 && p.time >= birth && p.time < birth + life) n += 1;
  }
  return n;
}

// Showcase descriptors + project core effects are registered once.
registerEffects(GALLERY_EFFECTS);

const TIMING_FX: EffectDescriptor[] = [
  {
    id: 'review.timing',
    element: 'fire',
    impactAt: 0.75,
    duration: 2,
    layers: [
      { kind: 'projectile', at: 0.2, from: 'source', to: 'target', travel: 0.55, arc: 1, model: 'orb', trail: 'ribbon', impact: 'review.timing.impact' },
      { kind: 'flash', at: 0.75, on: 'target', style: 'starburst' },
    ],
  },
  { id: 'review.timing.impact', element: 'fire', impactAt: 0, duration: 1, layers: [{ kind: 'flash', at: 0, on: 'target', style: 'cross' }] },
];
registerEffects(TIMING_FX);

// ---------------------------------------------------------------- 1. lifecycle / leaks

describe('1. soak: thousands of effects return every pool to baseline', () => {
  for (const tier of ['low', 'medium', 'high'] as const) {
    it(`soak ${tier}`, () => {
      const rt = makeRuntime(tier);
      const objectsBefore = countObjects(rt.group);
      const ids = listEffects().map((e) => e.id);
      let seed = 12345;
      const rnd = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      let plays = 0;
      let maxEffects = 0;
      let maxFull = 0;
      let maxQuads = 0;
      const clock = { t: 0 };
      const trace = traceQuads(rt, clock);
      const dt = 1 / 60;
      for (let f = 0; f < 60 * 300; f += 1) {
        clock.t += dt;
        if (f % 3 === 0) {
          const n = 1 + Math.floor(rnd() * 8);
          const targets = Array.from({ length: n }, () => ALL16[Math.floor(rnd() * 16)]);
          rt.play({ effect: ids[Math.floor(rnd() * ids.length)], source: rnd() < 0.5 ? heroRef('self') : S(Math.floor(rnd() * 8)), targets, rate: rnd() < 0.2 ? 2 : 1 });
          plays += 1;
        }
        rt.update(dt);
        const s = rt.stats();
        maxEffects = Math.max(maxEffects, s.effects);
        maxFull = Math.max(maxFull, s.effects - s.lean);
        maxQuads = Math.max(maxQuads, s.quads);
      }
      const exhausted = trace.filter((x) => x.mode.endsWith('(EXHAUSTED)')).length;
      const failBy = new Map<string, number>();
      for (const x of trace) if (x.mode.endsWith('(EXHAUSTED)')) failBy.set(x.mode, (failBy.get(x.mode) ?? 0) + 1);
      if (exhausted > 0) say(`soak ${tier} quad acquire failures by mode: ${JSON.stringify(Object.fromEntries(failBy))}`);
      // Drain: no new effects for 20 s.
      for (let f = 0; f < 60 * 20; f += 1) rt.update(dt);
      const s = rt.stats();
      say(`soak ${tier}: plays=${plays} maxActiveEffects=${maxEffects} full=${maxFull} (maxEffects ${TIER_SETTINGS[tier].maxEffects}) maxQuads=${maxQuads} quadAcquireFailures=${exhausted} after-drain: effects=${s.effects} quads=${s.quads} projectiles=${s.projectiles} timed=${rt.timed.active} strips=${visibleStrips(rt)} particlesVisible=${rt.particles.mesh.visible} objects ${objectsBefore}->${countObjects(rt.group)}`);
      // Budget (M4): full effects never exceed maxEffects (the rest play lean, impacts only).
      expect(maxFull).toBeLessThanOrEqual(TIER_SETTINGS[tier].maxEffects);
      // H2c: impact quads are never refused (tails give way). Cosmetic tails (decals, sigils,
      // columns, light pools, god-rays) may be refused under this synthetic load (QuadPool: the
      // caller skips the layer), but only rarely, so a regression still shows.
      const IMPACT_MODES = new Set(['starburst', 'glow', 'cross', 'ring', 'rays', 'shockwave', 'orb', 'sprite']); // = QuadPool IMPACT_MODES
      const refusedImpacts = trace.filter((x) => x.mode.endsWith('(EXHAUSTED)') && IMPACT_MODES.has(x.mode.replace('(EXHAUSTED)', ''))).length;
      say(`soak ${tier}: refused impacts=${refusedImpacts} refused tails=${exhausted - refusedImpacts} of ${trace.length} acquires`);
      expect(refusedImpacts).toBe(0);
      expect(exhausted - refusedImpacts).toBeLessThan(trace.length * 0.05);
      expect(s.effects).toBe(0);
      expect(s.quads).toBe(0);
      expect(s.projectiles).toBe(0);
      expect(rt.timed.active).toBe(0);
      expect(visibleStrips(rt)).toBe(0);
      expect(rt.particles.mesh.visible).toBe(false);
      expect(countObjects(rt.group)).toBe(objectsBefore);
      rt.dispose();
    }, 60_000);
  }
});

// ---------------------------------------------------------------- 2. timing

describe('2. timing: impacts land at impactAt / rate at any frame rate', () => {
  it('table', () => {
    const rows: string[] = [];
    let worst = 0;
    for (const fps of [240, 60, 30, 20]) {
      for (const rate of [0.5, 1, 2]) {
        const rt = makeRuntime('high');
        const clock = { t: 0 };
        const trace = traceQuads(rt, clock);
        const dt = 1 / fps;
        rt.play({ effect: 'review.timing', source: heroRef('self'), targets: [O(1)], rate });
        for (let f = 0; f < fps * 4; f += 1) {
          clock.t += dt;
          rt.update(dt);
        }
        const flash = trace.find((x) => x.mode === 'starburst');
        const land = trace.find((x) => x.mode === 'cross');
        const want = 0.75 / rate;
        const eFlash = ((flash?.t ?? NaN) - want) * 1000;
        const eLand = ((land?.t ?? NaN) - want) * 1000;
        worst = Math.max(worst, Math.abs(eLand), Math.abs(eFlash));
        rows.push(`${fps}fps rate ${rate}: want ${(want * 1000).toFixed(0)} ms, layer-flash ${eFlash >= 0 ? '+' : ''}${eFlash.toFixed(0)} ms, projectile-impact ${eLand >= 0 ? '+' : ''}${eLand.toFixed(0)} ms`);
      }
    }
    say(`timing (error vs impactAt/rate; measured at the frame the quad is acquired):\n  ${rows.join('\n  ')}`);
    say(`timing worst error ${worst.toFixed(0)} ms`);
    // One frame of quantisation is acceptable; anything above that at 20 fps is drift.
    expect(worst).toBeLessThanOrEqual(1000 / 20 + 1);
  });
});

// ---------------------------------------------------------------- 3. A6 fan-out

describe('3. A6: one instance fans out to 16 targets', () => {
  it('stagger over 16 targets on low', () => {
    const rt = makeRuntime('low');
    const clock = { t: 0 };
    const trace = traceQuads(rt, clock);
    const fx: EffectDescriptor = {
      id: 'review.fan',
      element: 'lightning',
      impactAt: 0.1,
      duration: 1.6,
      layers: [
        { kind: 'flash', at: 0.1, on: 'allTargets', stagger: 0.06, style: 'starburst', size: 1.1 },
        { kind: 'burst', at: 0.1, on: 'allTargets', stagger: 0.06, particles: 'lightningSparks', count: 20 },
        { kind: 'shockwave', at: 0.1, on: 'allTargets', stagger: 0.06, radius: 1.3 },
      ],
    };
    rt.play({ effect: fx, targets: ALL16 });
    let maxInst = 0;
    let lastEnd = 0;
    for (let f = 0; f < 60 * 3; f += 1) {
      clock.t += 1 / 60;
      rt.update(1 / 60);
      maxInst = Math.max(maxInst, rt.stats().effects);
      if (rt.stats().effects > 0) lastEnd = clock.t;
    }
    const flashes = trace.filter((x) => x.mode.startsWith('starburst'));
    say(`A6 16 targets low: instances max ${maxInst}, flashes ${flashes.length} (exhausted ${flashes.filter((x) => x.mode.includes('EXH')).length}), first ${flashes[0]?.t.toFixed(3)} last ${flashes.at(-1)?.t.toFixed(3)} s, instance alive until ${lastEnd.toFixed(2)} s`);
    expect(maxInst).toBe(1);
    expect(flashes.length).toBe(16);
  });
});

// ---------------------------------------------------------------- 4/5/6. budget and eviction

describe('4. instance eviction', () => {
  it('4a nested child evicts its own (oldest) parent mid-step on a full pool', () => {
    const rt = makeRuntime('low'); // 24 instance slots
    const clock = { t: 0 };
    const trace = traceQuads(rt, clock);
    const parent: EffectDescriptor = {
      id: 'review.parent',
      element: 'arcane',
      impactAt: 3,
      duration: 4,
      layers: [
        { kind: 'effect', at: 0.5, effect: 'review.child', on: 'target' },
        { kind: 'flash', at: 1.0, on: 'target', style: 'cross' }, // the parent's own hit
        { kind: 'decal', at: 3.0, on: 'target', decal: 'crack', fadeAfter: 0.2 },
      ],
    };
    const child: EffectDescriptor = { id: 'review.child', element: 'arcane', impactAt: 0, duration: 0.5, layers: [{ kind: 'flash', at: 0, on: 'target', style: 'ring' }] };
    const filler: EffectDescriptor = { id: 'review.filler', element: 'arcane', impactAt: 9, duration: 10, layers: [{ kind: 'light', at: 9.5, on: 'target', duration: 0.1 }] };
    registerEffects([parent, child, filler]);
    const pid = rt.play({ effect: 'review.parent', targets: [O(0)] });
    for (let i = 0; i < 23; i += 1) rt.play({ effect: 'review.filler', targets: [O(1)] });
    for (let f = 0; f < 60 * 4; f += 1) {
      clock.t += 1 / 60;
      rt.update(1 / 60);
    }
    const crossFlash = trace.filter((x) => x.mode === 'cross').length;
    const crack = trace.filter((x) => x.mode === 'crack').length;
    const ring = trace.filter((x) => x.mode === 'ring').length;
    say(`4a nested eviction (low, 24 slots full): child ring flashes=${ring}, parent's own flash at 1.0 s fired=${crossFlash}, parent's decal at 3.0 s fired=${crack}, parent id ${pid} isPlaying after 0.6 s = see below`);
    expect(crossFlash).toBe(1);
    expect(crack).toBe(1);
  });

  it('4b hard cap kills an effect BEFORE its impact (contract: never impacts)', () => {
    const rt = makeRuntime('low');
    const clock = { t: 0 };
    const trace = traceQuads(rt, clock);
    const pre: EffectDescriptor = { id: 'review.pre', element: 'fire', impactAt: 1.0, duration: 1.5, layers: [{ kind: 'flash', at: 1.0, on: 'target', style: 'starburst' }] };
    registerEffects([pre]);
    for (let i = 0; i < 25; i += 1) rt.play({ effect: 'review.pre', targets: [O(i % 8)] });
    for (let f = 0; f < 120; f += 1) {
      clock.t += 1 / 60;
      rt.update(1 / 60);
    }
    const impacts = trace.filter((x) => x.mode.startsWith('starburst')).length;
    say(`4b 25 simultaneous pre-impact effects on low (maxEffects 8, 24 slots): impacts shown ${impacts}/25`);
    expect(impacts).toBe(25);
  });

  it('4c a looping aura is evicted by the budget like a finished tail', () => {
    const rt = makeRuntime('low'); // maxEffects 8
    const aura: EffectDescriptor = { id: 'review.aura', element: 'holy', impactAt: 0, duration: 1, loop: { period: 1 }, layers: [{ kind: 'light', at: 0, on: 'target', duration: 0.9 }] };
    const oneShot: EffectDescriptor = { id: 'review.shot', element: 'fire', impactAt: 0.2, duration: 1.2, layers: [{ kind: 'flash', at: 0.2, on: 'target' }] };
    registerEffects([aura, oneShot]);
    const auraId = rt.play({ effect: 'review.aura', targets: [S(0)] });
    for (let f = 0; f < 30; f += 1) rt.update(1 / 60);
    for (let i = 0; i < 8; i += 1) {
      rt.play({ effect: 'review.shot', targets: [O(i % 8)] });
      rt.update(1 / 60);
    }
    const alive = rt.isPlaying(auraId);
    say(`4c looping aura after 8 one-shots on low: isPlaying=${alive}`);
    expect(alive).toBe(true);
  });

  it('4d projectile pool exhaustion silently drops impacts', () => {
    const rt = makeRuntime('low'); // 16 projectile records
    const landed: string[] = [];
    const orig = rt.play.bind(rt);
    rt.play = (req, depth) => {
      if (req.effect === 'review.timing.impact') landed.push('x');
      return orig(req, depth);
    };
    const volley: EffectDescriptor = {
      id: 'review.volley',
      element: 'fire',
      impactAt: 0.6,
      duration: 1.5,
      layers: [{ kind: 'projectile', at: 0, from: 'source', to: 'allTargets', stagger: 0.02, travel: 0.6, arc: 1, model: 'orb', trail: 'ribbon', impact: 'review.timing.impact' }],
    };
    registerEffects([volley]);
    rt.play({ effect: 'review.volley', source: heroRef('self'), targets: ALL16 });
    rt.play({ effect: 'review.volley', source: heroRef('opponent'), targets: ALL16 });
    for (let f = 0; f < 120; f += 1) rt.update(1 / 60);
    say(`4d two 16-target volleys on low: impacts ${landed.length}/32`);
    expect(landed.length).toBe(32);
  });


  it('4f quad pool on low: 8 fireballs (= maxEffects) staggered 0.1 s', () => {
    const rt = makeRuntime('low');
    const clock = { t: 0 };
    const trace = traceQuads(rt, clock);
    for (let f = 0; f < 60 * 4; f += 1) {
      clock.t += 1 / 60;
      if (f % 6 === 0 && f < 48) rt.play({ effect: 'gallery.fireball', source: heroRef('self'), targets: [O(f / 6)] });
      rt.update(1 / 60);
    }
    const byMode = new Map<string, number>();
    for (const x of trace) byMode.set(x.mode, (byMode.get(x.mode) ?? 0) + 1);
    const impacts = trace.filter((x) => x.mode.startsWith('starburst'));
    say(`4f 8 fireballs on low (64 quads): impact starbursts ${impacts.filter((x) => !x.mode.includes('EXH')).length}/8 shown; acquisitions ${JSON.stringify(Object.fromEntries(byMode))}`);
    expect(impacts.filter((x) => !x.mode.includes('EXH')).length).toBe(8);
  });

  it('4g chain lightning over 8 targets on low: strips per hop', () => {
    const rt = makeRuntime('low');
    let fired = 0;
    let failed = 0;
    const orig = rt.beams.fire.bind(rt.beams);
    rt.beams.fire = (...a) => {
      const ok = orig(...a);
      if (ok) fired += 1;
      else failed += 1;
      return ok;
    };
    rt.play({ effect: 'gallery.chainLightning', source: heroRef('self'), targets: [O(0), O(1), O(2), O(3), O(4), O(5), O(6), O(7)] });
    rt.play({ effect: 'gallery.chainLightning', source: heroRef('opponent'), targets: [S(0), S(1), S(2), S(3), S(4), S(5), S(6), S(7)] });
    for (let f = 0; f < 120; f += 1) rt.update(1 / 60);
    say(`4g two 8-hop chain lightnings on low (8 beams, 24 strips): hops drawn ${fired}/16, dropped ${failed}`);
    expect(fired).toBe(16);
  });

  it('4e 14 simultaneous deaths: every unit shatters', () => {
    const rt = makeRuntime('high');
    let bursts = 0;
    const orig = rt.burstShatter.bind(rt);
    rt.burstShatter = (...a) => {
      bursts += 1;
      orig(...a);
    };
    const dying = [...Array.from({ length: 7 }, (_, i) => S(i)), ...Array.from({ length: 7 }, (_, i) => O(i))];
    rt.play({ effect: 'unit.death', targets: dying });
    let t = 0;
    let died = false;
    for (let f = 0; f < 120; f += 1) {
      t += 1 / 60;
      if (!died && t >= 0.3) {
        died = true;
        for (const u of dying) rt.onUnitDie(u as Extract<EntityRef, { kind: 'unit' }>, 0.22, 1);
      }
      rt.update(1 / 60);
    }
    say(`4e 14 deaths at once (board clear): shatter bursts ${bursts}/14`);
    expect(bursts).toBe(14);
  });
});

// ---------------------------------------------------------------- 7. edge cases

describe('7. robustness', () => {
  it('unknown ids, missing targets, zero/NaN/huge dt never throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rt = makeRuntime('medium');
    const bad: EffectDescriptor = {
      id: 'review.bad',
      element: 'fire',
      impactAt: 0,
      duration: 0,
      layers: [
        { kind: 'effect', at: 0, effect: 'does.not.exist' },
        { kind: 'custom', at: 0, impl: 'nope' },
        { kind: 'projectile', at: 0, from: 'source', to: 'target', travel: 0.3, arc: 1, model: 'orb', impact: 'nope.impact' },
        { kind: 'flash', at: 0, on: 'target' },
        { kind: 'beam', at: 0, from: 'source', to: 'allTargets', chain: true, duration: 0.3, style: 'lightning' },
        { kind: 'castCircle', at: 0, on: { screen: [0, 0] }, duration: 0.5 },
      ],
    };
    expect(() => {
      rt.play({ effect: 'no.such.effect', targets: [O(0)] });
      rt.play({ effect: bad, targets: [] });
      rt.play({ effect: bad, source: unitRef('self', 'ghost'), targets: [unitRef('opponent', 'gone')] });
      rt.play({ effect: 'gallery.fireball', source: heroRef('self'), targets: [O(0)], rate: Number.NaN });
      for (let i = 0; i < 1000; i += 1) rt.update(0);
      rt.update(60);
      rt.update(-1);
      for (let i = 0; i < 600; i += 1) rt.update(1 / 60);
    }).not.toThrow();
    const nanAlive = rt.stats().effects;
    say(`robustness: no throw; warnings ${warn.mock.calls.length}; instances still active after NaN-rate play + 10 s: ${nanAlive}`);
    expect(nanAlive).toBe(0);
    warn.mockRestore();
  });

  it('per-layer caps are enforced at runtime (count, layers > 64 warn)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rt = makeRuntime('high');
    const huge: EffectDescriptor = { id: 'review.huge', element: 'fire', impactAt: 0, duration: 1, layers: [{ kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 2_000_000 }] };
    let spawned = 0;
    const orig = rt.particles.spawn.bind(rt.particles);
    rt.particles.spawn = (p, d) => {
      spawned += 1;
      orig(p, d);
    };
    const t0 = performance.now();
    rt.play({ effect: huge, targets: [O(0)] });
    const ms = performance.now() - t0;
    const many: EffectDescriptor = {
      id: 'review.many',
      element: 'fire',
      impactAt: 0,
      duration: 1,
      layers: Array.from({ length: 70 }, (_, i) => ({ kind: 'flash' as const, at: 0, on: { world: [i * 0.01, 0, 0] as const } })),
    };
    const clock = { t: 0 };
    const trace = traceQuads(rt, clock);
    rt.play({ effect: many });
    say(`caps: burst count 2,000,000 spawned ${spawned} particles in ONE frame (${ms.toFixed(0)} ms on this CPU, buffer capacity ${rt.particles.size}); 70-layer effect fired ${trace.length} layers (dropped ${70 - trace.length}, warned)`);
    expect(spawned).toBeLessThanOrEqual(MAX_BURST);
    expect(liveParticles(rt)).toBeLessThanOrEqual(rt.particles.size);
    expect(warn.mock.calls.some((c) => String(c[1] ?? '').includes('layers'))).toBe(true);
    warn.mockRestore();
  });

  it('dispose() then reuse (StrictMode effect double-invoke on the memoised runtime)', () => {
    const rt = makeRuntime('high');
    rt.dispose();
    expect(() => {
      rt.play({ effect: 'gallery.fireball', source: heroRef('self'), targets: [O(1)] });
      for (let f = 0; f < 120; f += 1) rt.update(1 / 60);
    }).not.toThrow();
    say('dispose-then-reuse: no throw (three re-uploads disposed geometry/materials on next render)');
  });
});

// ---------------------------------------------------------------- 8. determinism, reduced motion, rate

describe('8. determinism and accessibility', () => {
  it('same descriptor + seed sequence → identical particle buffers', () => {
    const run = () => {
      const rt = makeRuntime('high');
      rt.reseed(1);
      rt.play({ effect: 'gallery.fireball', source: heroRef('self'), targets: [O(1)] });
      rt.play({ effect: 'gallery.chainLightning', source: heroRef('self'), targets: [O(0), O(1), O(2), O(3)] });
      for (let f = 0; f < 90; f += 1) rt.update(1 / 60);
      return Float32Array.from((rt.particles as unknown as { data: Float32Array }).data);
    };
    const a = run();
    const b = run();
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) diff += 1;
    say(`determinism: differing floats between two identical runs: ${diff}`);
    expect(diff).toBe(0);
  });

  it('reduced motion: no shake/hit-stop/slow-mo, no starburst, fewer particles', () => {
    const calls: string[] = [];
    const host: VfxHost = { shake: () => calls.push('shake'), hitStop: () => calls.push('hitStop'), slowMotion: () => calls.push('slowMotion') };
    const count = (rm: boolean) => {
      const rt = makeRuntime('high', host, { reducedMotion: rm });
      const clock = { t: 0 };
      const trace = traceQuads(rt, clock);
      let spawned = 0;
      const orig = rt.particles.spawn.bind(rt.particles);
      rt.particles.spawn = (p, d) => {
        spawned += 1;
        orig(p, d);
      };
      calls.length = 0;
      rt.play({ effect: 'gallery.summon.legendary', targets: [S(1)] });
      rt.play({ effect: 'gallery.fireball', source: heroRef('self'), targets: [O(1)] });
      for (let f = 0; f < 180; f += 1) {
        clock.t += 1 / 60;
        rt.update(1 / 60);
      }
      return { spawned, host: [...calls], modes: [...new Set(trace.map((x) => x.mode))].sort().join(',') };
    };
    const normal = count(false);
    const calm = count(true);
    say(`reduced motion: particles ${normal.spawned} → ${calm.spawned}; host calls ${JSON.stringify(normal.host)} → ${JSON.stringify(calm.host)}; quad modes normal [${normal.modes}] calm [${calm.modes}]`);
    expect(calm.host).toEqual([]);
    expect(calm.modes.includes('starburst')).toBe(false);
  });

  it('allocation profile while projectiles fly (acceptance: zero per-frame allocations)', async () => {
    const rt = makeRuntime('high');
    const vol: EffectDescriptor = {
      id: 'review.alloc',
      element: 'fire',
      impactAt: 5,
      duration: 6,
      layers: [
        { kind: 'projectile', at: 0, from: 'source', to: 'allTargets', travel: 5, arc: 2, model: 'orb', trail: 'sparks' },
        { kind: 'ribbon', at: 0, on: 'allTargets', duration: 5 },
      ],
    };
    rt.play({ effect: vol, source: heroRef('self'), targets: [O(0), O(1), O(2), O(3), O(4), O(5), O(6), O(7)] });
    for (let f = 0; f < 30; f += 1) rt.update(1 / 60); // warm up
    const session = new Session();
    session.connect();
    await session.post('HeapProfiler.enable');
    await session.post('HeapProfiler.startSampling', { samplingInterval: 32 });
    for (let f = 0; f < 240; f += 1) rt.update(1 / 60);
    const { profile } = (await session.post('HeapProfiler.stopSampling')) as { profile: { head: Node } };
    session.disconnect();
    interface Node { callFrame: { functionName: string; url: string; lineNumber: number }; selfSize: number; children: Node[] }
    const sites = new Map<string, number>();
    const walk = (n: Node) => {
      if (n.selfSize > 0 && /vfx\/runtime/.test(n.callFrame.url)) {
        const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/.*src\//, 'src/').replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
        sites.set(k, (sites.get(k) ?? 0) + n.selfSize);
      }
      n.children.forEach(walk);
    };
    walk(profile.head);
    const top = [...sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const total = top.reduce((s, [, v]) => s + v, 0);
    say(`allocation sampling over 240 frames (8 projectiles + 8 ribbons in flight): ~${(total / 1024).toFixed(1)} KiB sampled in vfx/runtime frames\n  ${top.map(([k, v]) => `${(v / 1024).toFixed(1)} KiB  ${k}`).join('\n  ')}`);
  });
});
