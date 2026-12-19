import { describe, expect, it } from 'vitest';
import { SOUND_IDS } from '../../audio/soundIds';
import { ELEMENTS } from '../../domain/types';
import { DIRECTOR_EFFECTS } from '../../match/cues';
import { TIMINGS } from '../../match/presenters/timings';
import { getEffect, listEffects, validateEffect } from '../registry';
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

  it('every element has the full family (projectile, random projectile, impact, cast, support, attack, death, flair)', () => {
    for (const el of ELEMENTS) {
      for (const id of [`projectile.${el}`, `projectile.${el}.random`, `impact.${el}`, `cast.${el}`, `support.${el}`, `support.${el}.random`, `attack.${el}`, `death.${el}`, `flair.${el}`]) {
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

  it('every sound id exists in the SFX manifest', () => {
    for (const effect of all) for (const id of layerSounds(effect)) expect(sounds.has(id), `${effect.id}: ${id}`).toBe(true);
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

  it('readability: flashes stay compact (≤ 1.3 world radius; only the big moments may reach 1.6)', () => {
    const big = new Set(['hero.defeat']);
    for (const effect of all) {
      for (const layer of effect.layers) {
        if (layer.kind !== 'flash') continue;
        expect(layer.size ?? 1.2, `${effect.id} flash`).toBeLessThanOrEqual(big.has(effect.id) ? 1.6 : 1.3);
        expect(layer.duration ?? 0.42, `${effect.id} flash duration`).toBeLessThanOrEqual(0.3);
      }
    }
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
