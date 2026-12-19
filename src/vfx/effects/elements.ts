import { ELEMENTS, type Element } from '../../domain/types';
import type { EffectDescriptor, EffectLayer } from '../types';
import { BOLTS, bless, bolt, charge, dice, fateMark, fx, gift, hit, INK, n, spellSound, type Layers } from './kit';

/**
 * Generic per-element effects the director asks for by id (`DIRECTOR_EFFECTS`), plus the
 * element families the card catalogue builds on:
 *
 * - `projectile.<el>`         chosen-target cast: charge → flight → inked element hit.
 * - `projectile.<el>.random`  same with the random-target "dice" signature (TARGETING §6.3).
 * - `impact.<el>`             continuation hit at a target (no source).
 * - `cast.<el>`               flourish at the caster when nothing on the board is hit.
 * - `support.<el>[.random]`   beneficial transfer (heal, buff, shield) — no inked hit.
 * - `attack.<el>`             a unit's melee contact tinted by its element (catalogue
 *                             `attackImpact`; the director forces 'physical', so the element hit
 *                             is composed with an explicit element).
 * - `impact.melee` / `impact.heavy`.
 *
 * Every one of these exists for all 8 elements, so nothing ever plays "no effect".
 */

const LAUNCH = 0.12;

/** Lightning does not fly: a forked bolt cracks from caster to every target. */
function lightningProjectile(random: boolean): EffectDescriptor {
  const impactAt = random ? 0.36 : 0.22;
  const strike = impactAt - 0.03;
  const layers: Layers = [
    ...charge('lightning', { duration: impactAt + 0.12 }),
    { kind: 'burst', at: 0, on: 'source', particles: 'lightningSparks', count: 8, shape: 'sphere', radius: 0.6, direction: 'random', life: 0.2, emitFor: strike },
    ...(random ? dice({ duration: 0.22 }) : []),
    { kind: 'beam', at: strike, from: 'source', to: 'allTargets', duration: 0.26, style: 'lightning', width: 0.26, branches: 3, stagger: 0.045 },
    { kind: 'beam', at: strike + 0.07, from: 'source', to: 'allTargets', duration: 0.16, style: 'lightning', width: 0.14, branches: 1, stagger: 0.045, minTier: 'medium' },
    ...(random ? fateMark({ at: strike - 0.12 }) : []),
    ...hit('lightning', { at: impactAt }),
  ];
  return fx({
    id: random ? 'projectile.lightning.random' : 'projectile.lightning',
    element: 'lightning',
    impactAt,
    duration: impactAt + 0.5,
    layers,
    sound: { start: spellSound('lightning', 'cast'), impact: spellSound('lightning', 'impact') },
  });
}

/** Holy flies as a golden bolt and lands as a lance of light from above. */
function holyLance(at: number, opts: { lite?: boolean } = {}): Layers {
  return [
    { kind: 'beam', at: at - 0.05, from: 'allTargets', offset: [0, 5.5, 0], to: 'allTargets', duration: 0.24, style: 'holy', width: 0.42, stagger: 0.045, ...(opts.lite ? { minTier: 'high' as const } : {}) },
  ];
}

function projectile(el: Element, random: boolean): EffectDescriptor {
  if (el === 'lightning') return lightningProjectile(random);
  const b = BOLTS[el];
  const launch = random ? 0.3 : LAUNCH;
  const impactAt = Math.round((launch + b.travel) * 1000) / 1000;
  const layers: Layers = [
    ...charge(el, { duration: impactAt + 0.1 }),
    ...(random ? dice({ duration: 0.28 }) : []),
    bolt(el, { at: launch, random }),
    ...(random ? fateMark({ at: impactAt - 0.22 }) : []),
    ...(el === 'holy' ? holyLance(impactAt) : []),
    ...hit(el, { at: impactAt }),
  ];
  return fx({
    id: random ? `projectile.${el}.random` : `projectile.${el}`,
    element: el,
    impactAt,
    duration: impactAt + 0.55,
    layers,
    sound: { start: spellSound(el, 'cast'), impact: spellSound(el, 'impact') },
  });
}

function impact(el: Element): EffectDescriptor {
  return fx({
    id: `impact.${el}`,
    element: el,
    impactAt: 0,
    duration: 0.5,
    layers: [...(el === 'holy' ? holyLance(0.05, { lite: true }).map((l) => ({ ...l, at: 0 })) : []), ...hit(el, { at: 0, scale: 0.85 })],
    sound: { impact: spellSound(el, 'impact') },
  });
}

/** Flourish at the caster when the effect has nothing to fly at (draw, mana, summon). */
function cast(el: Element): EffectDescriptor {
  const impactAt = 0.38;
  const ribbonRamp = el === 'fire' ? 'runeMagenta' : el === 'physical' ? 'shieldGold' : 'element';
  const motes = el === 'fire' ? 'embers' : el === 'frost' ? 'snow' : el === 'holy' ? 'feathers' : el === 'shadow' ? 'glowMotes' : el === 'nature' ? 'leaves' : el === 'lightning' ? 'lightningSparks' : el === 'physical' ? 'sparks' : 'runes';
  const layers: Layers = [
    ...charge(el, { on: 'source', duration: 0.75, scale: 1.05 }),
    { kind: 'ribbon', at: 0.05, on: 'source', duration: 0.5, turns: 1.6, height: 1.6, width: 0.2, ramp: ribbonRamp, runes: true, minTier: 'medium' },
    { kind: 'burst', at: impactAt, on: 'source', particles: motes, count: 14, shape: 'token', direction: 'up', speed: 2.2, life: 0.8 },
    { kind: 'flash', at: impactAt, on: 'source', offset: [0, 0.5, 0], style: el === 'frost' || el === 'holy' || el === 'lightning' ? 'cross' : 'starburst', size: 0.55, duration: 0.16, color: el === 'fire' ? 'accent' : 'highlight' },
    { kind: 'shockwave', at: impactAt, on: 'source', radius: 1.4, duration: 0.35, color: el === 'fire' ? INK.magenta : 'core', thickness: 0.12, minTier: 'medium' },
  ];
  return fx({ id: `cast.${el}`, element: el, impactAt, duration: 0.9, layers, sound: { start: spellSound(el, 'cast') } });
}

const SUPPORT_LOOK: Record<Element, { particles: 'healCrosses' | 'starMotes' | 'glowMotes' | 'leaves' | 'snow' | 'feathers'; ramp: 'heal' | 'shieldGold' | 'holy' | 'arcane' | 'nature' | 'teal' | 'frost' | 'element' }> = {
  fire: { particles: 'glowMotes', ramp: 'element' },
  frost: { particles: 'snow', ramp: 'frost' },
  lightning: { particles: 'starMotes', ramp: 'teal' },
  arcane: { particles: 'starMotes', ramp: 'arcane' },
  holy: { particles: 'feathers', ramp: 'holy' },
  shadow: { particles: 'glowMotes', ramp: 'element' },
  nature: { particles: 'leaves', ramp: 'nature' },
  physical: { particles: 'starMotes', ramp: 'shieldGold' },
};

/** Beneficial transfer: a soft mote arcs from the caster and blooms gently at each target. */
function support(el: Element, random: boolean): EffectDescriptor {
  const launch = random ? 0.3 : 0.1;
  const travel = 0.36;
  const impactAt = launch + travel;
  const look = SUPPORT_LOOK[el];
  const layers: Layers = [
    ...charge(el, { duration: impactAt, scale: 0.85, motes: false }),
    ...(random ? dice({ duration: 0.28 }) : []),
    gift(el, { at: launch, travel, random }),
    ...(random ? fateMark({ at: impactAt - 0.22 }) : []),
    ...bless({ at: impactAt, particles: look.particles, ramp: look.ramp }),
  ];
  return fx({ id: random ? `support.${el}.random` : `support.${el}`, element: el, impactAt, duration: impactAt + 0.55, layers, sound: { start: spellSound(el, 'cast') } });
}

/**
 * Melee contact (`impact.melee`): a white-gold comic starburst with a dark rim, sparks and stone
 * chips at both struck entities. Compact: the tokens and the numbers stay readable.
 */
function melee(heavy: boolean): EffectDescriptor {
  const s = heavy ? 1.15 : 0.95;
  const layers: Layers = [
    { kind: 'flash', at: 0, on: 'allTargets', style: 'starburst', size: 0.85 * s, duration: heavy ? 0.2 : 0.16, color: 'white' },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'sparks', count: n(heavy ? 18 : 12), direction: 'radial', speed: heavy ? 8.5 : 7, life: 0.3 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'rocks', count: n(heavy ? 8 : 4), direction: 'up', speed: heavy ? 4.2 : 3.2, size: heavy ? 0.2 : 0.15 },
    { kind: 'burst', at: 0.02, on: 'allTargets', particles: 'dust', count: n(heavy ? 9 : 5), shape: 'ring', radius: 0.6, direction: 'radial', speed: 1.8, life: 0.55 },
    { kind: 'shockwave', at: 0, on: 'allTargets', radius: heavy ? 1.35 : 1.0, duration: heavy ? 0.32 : 0.26, color: 'highlight', thickness: 0.15, minTier: heavy ? undefined : 'medium' },
  ];
  if (heavy) {
    layers.push(
      { kind: 'shockwave', at: 0.02, on: 'target', radius: 0.95, duration: 0.24, color: INK.white, style: 'upright', thickness: 0.1, minTier: 'medium' },
      { kind: 'decal', at: 0, on: 'target', decal: 'crack', size: 0.95, fadeAfter: 0.8, color: '#E8E2D0' },
    );
  }
  return fx({ id: heavy ? 'impact.heavy' : 'impact.melee', element: 'physical', impactAt: 0, duration: 0.45, layers });
}

/**
 * Element-tinted melee contact for units whose attack carries their element: the plain contact
 * at both struck entities, and the element's hit at the defender (explicit element so the
 * director's forced 'physical' does not recolour it).
 */
function attack(el: Element): EffectDescriptor {
  // One inked shape only (the defender's element hit); the counter-hit on the attacker reads
  // as sparks and chips without a second flash, so the pair of tokens stays legible.
  const layers: EffectLayer[] = [
    { kind: 'effect', at: 0, on: 'target', effect: el === 'physical' ? 'impact.heavy' : `impact.${el}`, element: el },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'sparks', count: 8, direction: 'radial', speed: 6.5, life: 0.28 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'rocks', count: 3, direction: 'up', speed: 3, size: 0.14 },
  ];
  return fx({ id: `attack.${el}`, element: el, impactAt: 0, duration: 0.45, layers });
}

const all: EffectDescriptor[] = [melee(false), melee(true)];
for (const el of ELEMENTS) {
  all.push(projectile(el, false), projectile(el, true), impact(el), cast(el), support(el, false), support(el, true), attack(el));
}

export const effects: EffectDescriptor[] = all;
