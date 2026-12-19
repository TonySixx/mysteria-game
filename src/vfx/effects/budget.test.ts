// @vitest-environment node
import { DataTexture, Object3D } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EntityRef } from '../../domain/entities';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { registerAnchor } from '../../scene/anchors/anchors';
import { VfxRuntime } from '../runtime/VfxRuntime';
import type { VfxTextures } from '../runtime/textures/vfxTextures';
import type { VfxOutcome } from '../types';

/**
 * Worst case of the brief: an area spell on 14 units and both heroes in one beat, on every tier.
 * Plays the real descriptors through the real runtime (stub textures) and measures, per frame,
 * the live quads / strips / projectiles / particles and any pool or budget overflow (a dropped
 * layer is a visible hole in the effect). Draw calls ≈ quads + strips + projectiles + 1
 * (particles are one instanced mesh). `VFX_BUDGET_REPORT=1` prints the table.
 */

const tex = (): DataTexture => new DataTexture(new Uint8Array(4), 1, 1);
const textures: VfxTextures = { sprites: tex(), noise: tex(), ramps: tex() };

const UNITS: EntityRef[] = [];
const offs: Array<() => void> = [];

beforeAll(() => {
  const place = (key: string, x: number, z: number) => {
    const o = new Object3D();
    o.position.set(x, 0, z);
    o.updateMatrixWorld();
    offs.push(registerAnchor(key, o));
  };
  for (let i = 0; i < 7; i += 1) {
    place(`unit:s${i}`, -5.4 + i * 1.8, 1.6);
    place(`unit:o${i}`, -5.4 + i * 1.8, -1.6);
    UNITS.push({ kind: 'unit', side: 'self', id: `s${i}` }, { kind: 'unit', side: 'opponent', id: `o${i}` });
  }
  place('hero:self', 0, 4.2);
  place('hero:opponent', 0, -4.2);
});
afterAll(() => {
  while (offs.length) offs.pop()?.();
});

const ME: EntityRef = { kind: 'hero', side: 'self' };
const FOE: EntityRef = { kind: 'hero', side: 'opponent' };

interface Peak {
  quads: number;
  strips: number;
  projectiles: number;
  particles: number;
  spawned: number;
  droppedQuads: number;
  droppedStrips: number;
  drawCalls: number;
}

interface Internals {
  particles: { spawn: (p: { life: number }, delay?: number) => void; now: number };
  quads: { acquire: (...a: unknown[]) => unknown; activeCount: number };
  strips: { acquire: (...a: unknown[]) => unknown; items: Array<{ active: boolean }> };
  projectiles: { active: number };
}

function measure(tier: QualityTier, effect: string, source: EntityRef, targets: EntityRef[], outcomes?: VfxOutcome[]): Peak {
  const t = TIER_SETTINGS[tier];
  const runtime = new VfxRuntime(textures, { tier, particleBudget: t.particleBudget, maxEffects: t.maxEffects, reducedMotion: false, colorBlind: false }, {});
  const r = runtime as unknown as Internals;
  const live: number[] = [];
  const peak: Peak = { quads: 0, strips: 0, projectiles: 0, particles: 0, spawned: 0, droppedQuads: 0, droppedStrips: 0, drawCalls: 0 };
  const spawn = r.particles.spawn.bind(r.particles);
  r.particles.spawn = (p, delay = 0) => {
    peak.spawned += 1;
    live.push(r.particles.now + delay + p.life);
    spawn(p, delay);
  };
  const acquireQuad = r.quads.acquire.bind(r.quads);
  r.quads.acquire = (...a) => {
    const q = acquireQuad(...a);
    if (!q) peak.droppedQuads += 1;
    return q;
  };
  const acquireStrip = r.strips.acquire.bind(r.strips);
  r.strips.acquire = (...a) => {
    const s = acquireStrip(...a);
    if (!s) peak.droppedStrips += 1;
    return s;
  };
  runtime.play({ effect, source, targets, ...(outcomes ? { outcomes } : {}) });
  for (let f = 0; f < 150; f += 1) {
    runtime.update(1 / 60);
    const now = r.particles.now;
    const particles = live.filter((end) => end > now).length;
    const strips = r.strips.items.filter((i) => i.active).length;
    peak.quads = Math.max(peak.quads, r.quads.activeCount);
    peak.strips = Math.max(peak.strips, strips);
    peak.projectiles = Math.max(peak.projectiles, r.projectiles.active);
    peak.particles = Math.max(peak.particles, particles);
    peak.drawCalls = Math.max(peak.drawCalls, r.quads.activeCount + strips + r.projectiles.active + 1);
  }
  runtime.dispose();
  return peak;
}

/** The heaviest area plays in the catalogue (all 16 characters). */
const AREA = ['spell.arcaneExplosion', 'spell.infernoWave', 'spell.hellfire', 'spell.holyNova', 'spell.arcaneStorm', 'spell.massDispel', 'spell.glacialBurst', 'buff.wave.nature', 'cast.fire', 'impact.fire', 'unit.death', 'unit.summon.legendary', 'card.fireDragon.summon', 'hero.defeat'];

describe('VFX budget: area spell on 14 units + 2 heroes', () => {
  const rows: string[] = [];
  afterAll(() => {
    if (process.env.VFX_BUDGET_REPORT) console.log(['tier    effect                    quads strips proj particles(spawned) draws dropQ dropS', ...rows].join('\n'));
  });

  for (const tier of ['low', 'medium', 'high'] as const) {
    for (const effect of AREA) {
      it(`${effect} fits the ${tier} tier`, () => {
        const targets = [...UNITS, ME, FOE];
        // Without outcomes every `when` variant fires: the heaviest case.
        const p = measure(tier, effect, ME, targets);
        rows.push(`${tier.padEnd(7)} ${effect.padEnd(25)} ${String(p.quads).padStart(5)} ${String(p.strips).padStart(6)} ${String(p.projectiles).padStart(4)} ${String(p.particles).padStart(9)}(${p.spawned}) ${String(p.drawCalls).padStart(5)} ${p.droppedQuads} ${p.droppedStrips}`);
        expect(p.droppedQuads, 'quads dropped (pool full)').toBe(0);
        expect(p.droppedStrips, 'strips dropped (pool full)').toBe(0);
        expect(p.particles, 'live particles over the tier budget').toBeLessThanOrEqual(TIER_SETTINGS[tier].particleBudget);
      });
    }
  }

  it('a lethal area with outcomes stays inside the low tier too', () => {
    const targets = [...UNITS, ME, FOE];
    const outcomes = targets.map((_, i) => (i % 3 === 0 ? 'lethal' : i % 3 === 1 ? 'damage' : 'shieldPop') as VfxOutcome);
    const p = measure('low', 'spell.arcaneExplosion', ME, targets, outcomes);
    expect(p.droppedQuads).toBe(0);
    expect(p.particles).toBeLessThanOrEqual(TIER_SETTINGS.low.particleBudget);
  });
});
