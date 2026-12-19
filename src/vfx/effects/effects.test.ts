import { describe, expect, it } from 'vitest';
import { SOUND_IDS } from '../../audio/soundIds';
import { ELEMENTS } from '../../domain/types';
import { DIRECTOR_EFFECTS } from '../../match/cues';
import { TIMINGS } from '../../match/presenters/timings';
import { getEffect, listEffects, registryIssues, validateEffect } from '../registry';
import { DESCRIPTOR_SOUND, TRAVEL_SOUND } from './kit';
import type { EffectDescriptor, EffectLayer } from '../types';

const ids = new Set(listEffects().map((e) => e.id));
const sounds = new Set<string>(SOUND_IDS);

/** `impact.<element>` → one id per element; plain ids stay as they are. */
function expand(id: string): string[] {
  return id.includes('<element>') ? ELEMENTS.map((el) => id.replace('<element>', el)) : [id];
}

function layerSounds(effect: EffectDescriptor): string[] {
  const out = [effect.sound?.start, effect.sound?.impact].filter((s): s is string => !!s);
  for (const layer of effect.layers) if (layer.kind === 'sound') out.push(layer.id);
  return out;
}

describe('vfx content: director coverage', () => {
  const directorIds = Object.keys(DIRECTOR_EFFECTS).flatMap(expand);

  it.each(directorIds)('%s is authored', (id) => {
    expect(getEffect(id), id).toBeDefined();
  });

  it('every element has the full family (projectile, impact, cast, support, attack, death, flair)', () => {
    for (const el of ELEMENTS) {
      for (const id of [`projectile.${el}`, `impact.${el}`, `cast.${el}`, `support.${el}`, `attack.${el}`, `death.${el}`, `flair.${el}`]) {
        expect(ids.has(id), id).toBe(true);
      }
    }
  });
});

describe('vfx content: descriptors are sound', () => {
  const all = listEffects();

  it.each(all.map((e) => [e.id, e] as const))('%s validates (with composition check)', (_id, effect) => {
    expect(validateEffect(effect, ids)).toEqual([]);
  });

  it('every sound id exists in the SFX manifest and is one a descriptor may name (audio README)', () => {
    for (const effect of all) {
      for (const id of layerSounds(effect)) {
        expect(sounds.has(id), `${effect.id}: ${id} not in SOUND_IDS`).toBe(true);
        // Semantic ids (card.*, unit.shield.*, unit.freeze, hero.power.*, secret.*, …) belong to audio/match.
        expect(DESCRIPTOR_SOUND.test(id), `${effect.id}: ${id} is owned by audio/match`).toBe(true);
      }
      const travel = effect.sound?.travel;
      if (travel) {
        expect(sounds.has(travel), `${effect.id}: ${travel} not in SOUND_IDS`).toBe(true);
        expect(TRAVEL_SOUND.test(travel), `${effect.id}: ${travel} is not a travel loop`).toBe(true);
      }
    }
  });

  it('every effect with a flying projectile (non-physical) has a travel loop', () => {
    const missing = all.filter((e) => e.element !== 'physical' && e.layers.some((l) => l.kind === 'projectile') && !e.sound?.travel).map((e) => e.id);
    expect(missing).toEqual([]);
  });

  it('every spell, hero power and aimed effect sounds on cast and (unless physical) on impact', () => {
    const silent: string[] = [];
    const noImpact: string[] = [];
    for (const effect of all) {
      if (!/^(spell|power|projectile|chill|drain|curse|heal\.transfer|shield\.give|support)\./.test(effect.id)) continue;
      const ids = layerSounds(effect);
      if (ids.length === 0) silent.push(effect.id);
      const aimed = /^(spell|power|projectile)\./.test(effect.id) && effect.element !== 'physical';
      if (aimed && !ids.some((id) => /\.(impact|aoe)$/.test(id))) noImpact.push(effect.id);
    }
    expect(silent, 'silent').toEqual([]);
    expect(noImpact, 'no impact sound').toEqual([]);
  });

  it('no descriptor adds camera shake, hit-stop or slow motion (the director owns accents)', () => {
    const banned: EffectLayer['kind'][] = ['screenShake', 'hitStop', 'slowMotion'];
    for (const effect of all) for (const layer of effect.layers) expect(banned.includes(layer.kind), `${effect.id}: ${layer.kind}`).toBe(false);
  });

  it('impact lands before the end and every effect fits the pacing budget', () => {
    for (const effect of all) {
      expect(effect.impactAt, effect.id).toBeLessThan(effect.duration);
      // Ordinary actions ≈ 1–1.5 s; only the legendary summon and hero defeat may run longer.
      const long = effect.id === 'unit.summon.legendary' || effect.id === 'hero.defeat' || effect.id.startsWith('card.') && effect.id.endsWith('.summon');
      expect(effect.duration, effect.id).toBeLessThanOrEqual(long ? 2.1 : 1.5);
      expect(effect.impactAt, effect.id).toBeLessThanOrEqual(long ? 0.95 : 0.8);
    }
  });

  it('readability: light flashes ≤ 1.2, inked shapes ≤ 1.76 and only ≤ 0.25 s above 1.2, all ≤ 0.3 s', () => {
    for (const effect of all) {
      for (const layer of effect.layers) {
        if (layer.kind !== 'flash') continue;
        const inked = layer.style === undefined || layer.style === 'starburst' || layer.style === 'cross' || layer.style === 'rays';
        const size = layer.size ?? 1;
        expect(size, `${effect.id} ${layer.style ?? 'starburst'} flash`).toBeLessThanOrEqual(inked ? 1.76 : 1.2);
        expect(layer.duration ?? 0.42, `${effect.id} flash duration`).toBeLessThanOrEqual(size > 1.2 ? 0.25 : 0.3);
      }
    }
  });

  it('the registry reports no issues over the whole catalogue (known ids, cycles, limits)', () => {
    expect(registryIssues()).toEqual([]);
  });
});

describe('vfx content: director timing contract', () => {
  const summon = TIMINGS.summon;
  it.each([
    ['unit.summon', summon.common.slamAt],
    ['unit.summon.rare', summon.rare.slamAt],
    ['unit.summon.epic', summon.epic.slamAt],
    ['unit.summon.legendary', summon.legendary.slamAt],
    ['unit.summon.token', summon.token.slamAt],
    ['unit.death', TIMINGS.death.crack],
    ['hero.swap', TIMINGS.swap.swapAt],
    ['deck.fatigue', TIMINGS.fatigue.impactAt],
    ['unit.control', TIMINGS.control.landAt],
    ['secret.reveal', TIMINGS.secret.reveal.commitAt],
  ])('%s impacts at the director beat (%s s)', (id, at) => {
    expect(getEffect(id)?.impactAt).toBeCloseTo(at, 3);
  });

  it('summon tiers stay inside their beat (≤ duration + 0.1 s tail)', () => {
    expect(getEffect('unit.summon')!.duration).toBeLessThanOrEqual(summon.common.duration + 0.1);
    expect(getEffect('unit.summon.rare')!.duration).toBeLessThanOrEqual(summon.rare.duration + 0.1);
    expect(getEffect('unit.summon.epic')!.duration).toBeLessThanOrEqual(summon.epic.duration + 0.1);
    expect(getEffect('unit.summon.legendary')!.duration).toBeLessThanOrEqual(summon.legendary.duration);
    expect(getEffect('unit.summon.token')!.duration).toBeLessThanOrEqual(summon.token.duration + 0.1);
  });

  it('cast.<element> leads like the director expects (cast.noTargetLead)', () => {
    for (const el of ELEMENTS) expect(getEffect(`cast.${el}`)!.impactAt).toBeCloseTo(TIMINGS.cast.noTargetLead, 3);
  });

  it('attack impacts and continuation impacts land on contact (impactAt 0)', () => {
    for (const id of ['impact.melee', 'impact.heavy', ...ELEMENTS.map((el) => `impact.${el}`), ...ELEMENTS.map((el) => `attack.${el}`)]) expect(getEffect(id)!.impactAt, id).toBe(0);
  });

  it('damaging projectiles vary by outcome: struck, killing blow, shield deflect, fizzle', () => {
    for (const id of [...ELEMENTS.map((el) => `projectile.${el}`), 'spell.fireball', 'spell.frostbolt', 'spell.lightningBolt']) {
      const whens = getEffect(id)!.layers.map((l) => l.when ?? []);
      for (const outcome of ['damage', 'lethal', 'shieldPop', 'none'] as const) expect(whens.some((w) => w.includes(outcome)), `${id} ${outcome}`).toBe(true);
      // The full element hit never plays on a blocked or empty blow.
      expect(whens.filter((w) => w.includes('damage')).every((w) => !w.includes('shieldPop') && !w.includes('none')), id).toBe(true);
    }
  });

  it('aimed effects look different for chosen and random targets (TARGETING §6.3), additively', () => {
    for (const id of [...ELEMENTS.map((el) => `projectile.${el}`), ...ELEMENTS.map((el) => `support.${el}`), 'chill.frost', 'shield.give']) {
      const layers = getEffect(id)!.layers;
      expect(layers.some((l) => l.mode === 'random' && l.kind === 'burst' && l.particles === 'hexShards'), `${id} dice`).toBe(true);
      expect(layers.some((l) => l.mode === 'chosen'), `${id} lock ring`).toBe(true);
      // The flight itself is shared: a play without a mode never shows two projectiles.
      expect(layers.filter((l) => l.kind === 'projectile' && l.mode).length, id).toBe(0);
    }
  });

  it('mixed spells split damage and healing looks by outcome (Holy Nova, Holy Strike)', () => {
    for (const id of ['spell.holyNova', 'spell.holyStrike']) {
      const whens = getEffect(id)!.layers.map((l) => l.when ?? []);
      expect(whens.some((w) => w.includes('damage') && !w.includes('heal')), id).toBe(true);
      expect(whens.some((w) => w.includes('heal') && !w.includes('damage')), id).toBe(true);
    }
  });

  it('area hits are spaced like cascade.area', () => {
    for (const effect of listEffects()) {
      for (const layer of effect.layers) {
        if (!('on' in layer) || layer.on !== 'allTargets' || layer.stagger === undefined || layer.stagger === 0) continue;
        if (effect.id.startsWith('unit.death') || effect.id.startsWith('death.') || effect.id.startsWith('card.') || effect.id === 'unit.banish' || effect.id === 'keyword.thaw') continue;
        expect(layer.stagger, `${effect.id} ${layer.kind}`).toBeCloseTo(TIMINGS.cascade.area, 3);
      }
    }
  });
});
