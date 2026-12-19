import { ELEMENTS, type Element } from '../../domain/types';
import type { EffectDescriptor, ParticlePreset, ThemeColor } from '../types';
import { aftermath, aimSignature, AREA_STAGGER, bless, bolt, charge, deathCore, fx, gift, hit, INK, n, spellSound, type Layers } from './kit';

/**
 * Card-level effects: hero powers, unit abilities (battlecry / trigger / deathrattle casts),
 * shared ability families (chill, heal transfer, drain, curse, shield gift), per-element epic
 * flair and death variants, and the legendary signature summons. The catalogue
 * (`vfx/catalog/cardEffects.ts`) maps every card to these ids.
 */

const st = { stagger: AREA_STAGGER };

// ─────────────────────────────────────────────────────────────── hero powers

const FIREBLAST = fx({
  id: 'power.fireblast',
  element: 'fire',
  impactAt: 0.46,
  duration: 1.0,
  layers: [
    ...charge('fire', { duration: 0.55 }),
    { kind: 'flash', at: 0.1, on: 'source', offset: [0, 0.7, 0], style: 'glow', size: 0.45, duration: 0.12, color: 'accent' },
    bolt('fire', { at: 0.12, travel: 0.34, scale: 0.85, arc: 1.2 }),
    ...hit('fire', { at: 0.46, scale: 0.95 }),
  ],
  sound: { start: spellSound('fire', 'cast'), impact: spellSound('fire', 'impact') },
});

const LESSER_HEAL = fx({
  id: 'power.lesserHeal',
  element: 'holy',
  impactAt: 0.4,
  duration: 0.95,
  layers: [
    // Single target (engine D2): a green-gold mote flies from the hero to the friendly character.
    ...charge('holy', { duration: 0.45, scale: 0.8, motes: false }),
    gift('holy', { at: 0.08, travel: 0.32, color: INK.heal }),
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.7, scale: 0.85, style: 'holy', color: INK.heal, spin: 0.4, ...st },
    { kind: 'ribbon', at: 0.04, on: 'allTargets', duration: 0.36, turns: 1.8, height: 1.7, radius: 1.1, width: 0.2, ramp: 'heal', runes: true, ...st },
    { kind: 'column', at: 0.32, on: 'allTargets', duration: 0.45, height: 2.4, radius: 0.5, style: 'light', color: '#DFFFE8', ...st },
    { kind: 'burst', at: 0.4, on: 'allTargets', particles: 'healCrosses', count: 12, shape: 'token', direction: 'up', speed: 1.6, life: 0.9, color: INK.heal, ...st },
    { kind: 'flash', at: 0.4, on: 'allTargets', style: 'glow', size: 0.65, duration: 0.22, color: '#DFFFE8', ...st },
  ],
  sound: { start: spellSound('holy', 'cast'), impact: spellSound('holy', 'impact') },
});

/** Protect: a stone-gold shield flies to the friendly minion (the wall itself is `keyword.taunt.gain`). */
const PROTECT = fx({
  id: 'power.protect',
  element: 'physical',
  impactAt: 0.42,
  duration: 0.9,
  layers: [
    ...charge('physical', { duration: 0.5, motes: false }),
    gift('physical', { at: 0.08, travel: 0.34, color: '#F2C14E' }),
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'cross', size: 0.6, duration: 0.14, color: '#F2C14E', ...st },
    { kind: 'burst', at: 0.42, on: 'allTargets', particles: 'hexShards', count: 8, shape: 'ring', radius: 0.8, direction: 'up', speed: 1.2, life: 0.5, color: '#F2C14E', ...st },
  ],
  sound: { start: spellSound('physical', 'cast') },
});

/** Battle Command: a red-gold war spark strikes the minion and it flares stronger (+1 attack). */
const BATTLE_COMMAND = fx({
  id: 'power.battleCommand',
  element: 'physical',
  impactAt: 0.42,
  duration: 0.9,
  layers: [
    ...charge('physical', { duration: 0.5, motes: false }),
    { kind: 'projectile', at: 0.1, from: 'source', to: 'allTargets', travel: 0.32, arc: 1.1, curve: 0.2, model: 'bolt', trail: 'ribbon', ease: 'accelerate', scale: 0.7, trailRamp: 'fire', color: '#FFB070', ...st },
    { kind: 'ribbon', at: 0.3, on: 'allTargets', duration: 0.3, turns: 1.4, height: 1.4, radius: 0.9, width: 0.18, ramp: 'fire', runes: true, ...st },
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'cross', size: 0.6, duration: 0.14, color: '#FFB070', ...st },
    { kind: 'burst', at: 0.42, on: 'allTargets', particles: 'sparks', count: 10, shape: 'token', direction: 'up', speed: 5, spread: 25, gravity: 3, life: 0.45, color: '#FFD08A', ...st },
  ],
  sound: { start: spellSound('physical', 'cast') },
});

/** Frost Nova (single target, engine D2): a frost ring leaves the hero and a shard pins the chosen enemy minion (freeze = keyword fx). */
const FROST_NOVA = fx({
  id: 'power.frostNova',
  element: 'frost',
  impactAt: 0.4,
  duration: 0.95,
  layers: [
    ...charge('frost', { duration: 0.5 }),
    { kind: 'shockwave', at: 0.06, on: 'source', radius: 2.4, duration: 0.35, color: 'core', thickness: 0.1 },
    bolt('frost', { at: 0.12, travel: 0.28 }),
    { kind: 'flash', at: 0.4, on: 'allTargets', style: 'cross', size: 0.6, duration: 0.14, color: INK.white, ...st },
    { kind: 'burst', at: 0.4, on: 'allTargets', particles: 'snow', count: 12, shape: 'token', direction: 'radial', speed: 1.8, life: 0.7, ...st },
  ],
  sound: { start: spellSound('frost', 'cast'), impact: spellSound('frost', 'impact') },
});

// ─────────────────────────────────────────────────────────────── ability families

/** Freeze-only zap (no damage): an ice shard and a snow puff; the shell is `keyword.freeze`. */
function chill(): EffectDescriptor {
  const launch = 0.08;
  const travel = 0.26;
  const impactAt = launch + travel;
  return fx({
    id: 'chill.frost',
    element: 'frost',
    impactAt,
    duration: impactAt + 0.5,
    layers: [
      ...charge('frost', { duration: impactAt, scale: 0.8, motes: false }),
      ...aimSignature({ impactAt }),
      bolt('frost', { at: launch, travel, scale: 0.85 }),
      { kind: 'flash', at: impactAt, on: 'allTargets', style: 'cross', size: 0.55, duration: 0.12, color: INK.white, ...st },
      { kind: 'burst', at: impactAt, on: 'allTargets', particles: 'snow', count: 12, shape: 'token', direction: 'radial', speed: 1.8, life: 0.7, ...st },
      { kind: 'burst', at: impactAt, on: 'allTargets', particles: 'iceShards', count: 5, shape: 'token', direction: 'radial', speed: 2.6, life: 0.45, size: 0.2, ...st },
    ],
    sound: { start: spellSound('frost', 'cast') },
  });
}

/** Healing sent to another character (unit battlecries, end-of-turn heals, deathrattle heals). */
function healTransfer(id: string, el: Element, big: boolean): EffectDescriptor {
  const launch = 0.1;
  const travel = big ? 0.42 : 0.34;
  const impactAt = launch + travel;
  const s = big ? 1.3 : 1;
  const layers: Layers = [
    ...charge(el, { duration: impactAt, scale: big ? 1 : 0.75, motes: false }),
    gift(el, { at: launch, travel, scale: big ? 1.3 : 1, color: INK.heal }),
    { kind: 'burst', at: 0.04, on: 'source', particles: 'healCrosses', count: n(6, s), shape: 'token', direction: 'up', speed: 1.2, life: 0.6, color: INK.heal },
    { kind: 'column', at: impactAt - 0.06, on: 'allTargets', duration: 0.4, height: 2.0 * s, radius: 0.45 * s, style: 'light', color: '#DFFFE8', ...st, ...(big ? {} : { minTier: 'medium' as const }) },
    { kind: 'burst', at: impactAt, on: 'allTargets', particles: 'healCrosses', count: n(10, s), shape: 'token', direction: 'up', speed: 1.5, life: 0.9, color: INK.heal, ...st },
    { kind: 'flash', at: impactAt, on: 'allTargets', style: 'glow', size: 0.6 * s, duration: 0.22, color: '#DFFFE8', ...st },
  ];
  if (big) layers.push({ kind: 'godRays', at: impactAt, on: 'allTargets', duration: 0.7, size: 2.4, rays: 10, color: '#E9FFD9', ...st, minTier: 'medium' });
  return fx({ id, element: el, impactAt, duration: impactAt + 0.72, layers, sound: { start: spellSound(el, 'cast') } });
}

/** Lifesteal / drain heal: dark-red motes stream from the unit into its hero. */
const DRAIN = fx({
  id: 'drain.shadow',
  element: 'shadow',
  impactAt: 0.42,
  duration: 0.95,
  layers: [
    { kind: 'burst', at: 0, on: 'source', particles: 'glowMotes', count: 10, shape: 'token', direction: 'up', speed: 1, life: 0.4, color: INK.blood },
    { kind: 'projectile', at: 0.06, from: 'source', to: 'allTargets', travel: 0.36, arc: 1.3, curve: 0.8, spiral: { radius: 0.2, turns: 2 }, model: 'orb', trail: 'ribbon', ease: 'decelerate', scale: 0.55, trailRamp: 'shadow', color: INK.blood, ...st },
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'glow', size: 0.6, duration: 0.22, color: '#FF7A9A', ...st },
    { kind: 'burst', at: 0.42, on: 'allTargets', particles: 'healCrosses', count: 8, shape: 'token', direction: 'up', speed: 1.4, life: 0.8, color: '#FF7A9A', ...st },
  ],
  sound: { start: spellSound('shadow', 'cast') },
});

/** Self-wound / curse on the own hero (Blood Cultist, Blood Knight, Dark Scholar, Cursed Imp…). */
const CURSE = fx({
  id: 'curse.blood',
  element: 'shadow',
  impactAt: 0.44,
  duration: 0.95,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.45, scale: 0.75, style: 'star', color: INK.blood, spin: -1.2 },
    { kind: 'projectile', at: 0.08, from: 'source', to: 'allTargets', travel: 0.36, arc: 1.0, curve: -0.7, model: 'skull', trail: 'smoke', ease: 'accelerate', scale: 0.9, color: '#FF5A6E', ...st },
    { kind: 'flash', at: 0.44, on: 'allTargets', style: 'ring', size: 0.8, duration: 0.24, color: INK.blood, ...st },
    { kind: 'burst', at: 0.44, on: 'allTargets', particles: 'smoke', count: 6, shape: 'sphere', radius: 0.7, direction: 'inward', attract: 0.8, color: '#3B0E1E', size: 0.4, life: 0.5, ...st },
    { kind: 'burst', at: 0.44, on: 'allTargets', particles: 'glowMotes', count: 10, shape: 'sphere', radius: 0.8, direction: 'inward', attract: 0.9, color: '#FF5A6E', life: 0.45, ...st },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

/** A divine shield sent to another minion (Ancient Protector, Twilight / Spirit Guardian). */
function shieldGive(): EffectDescriptor {
  const launch = 0.1;
  const travel = 0.34;
  const impactAt = launch + travel;
  return fx({
    id: 'shield.give',
    element: 'holy',
    impactAt,
    duration: impactAt + 0.5,
    layers: [
      ...charge('holy', { duration: impactAt, scale: 0.8, motes: false }),
      ...aimSignature({ impactAt }),
      gift('holy', { at: launch, travel, color: INK.goldPale }),
      { kind: 'flash', at: impactAt, on: 'allTargets', style: 'glow', size: 0.6, duration: 0.2, color: INK.goldPale, ...st },
      { kind: 'burst', at: impactAt, on: 'allTargets', particles: 'hexShards', count: 8, shape: 'ring', radius: 0.85, direction: 'up', speed: 0.8, life: 0.5, color: INK.goldPale, ...st },
    ],
    sound: { start: spellSound('holy', 'cast') },
  });
}

/** Buff sent to every friendly target (Elven Commander, aura givers). */
function buffWave(id: string, el: Element): EffectDescriptor {
  const impactAt = 0.42;
  return fx({
    id,
    element: el,
    impactAt,
    duration: 1.0,
    layers: [
      ...charge(el, { duration: 0.5, motes: false }),
      gift(el, { at: 0.1, travel: 0.32 }),
      ...bless({ at: impactAt, ramp: el === 'nature' ? 'nature' : 'shieldGold', particles: el === 'nature' ? 'leaves' : 'starMotes', lite: true }),
    ],
    sound: { start: spellSound(el, 'cast') },
  });
}

/** Taunt Collector: arcane tethers rip the taunts from every other minion into the collector. */
const TAUNT_COLLECTOR = fx({
  id: 'card.tauntCollector.cast',
  element: 'arcane',
  impactAt: 0.36,
  duration: 0.9,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.6, scale: 0.9, style: 'hex', color: '#F2C14E', spin: 1.2 },
    { kind: 'beam', at: 0.12, from: 'source', to: 'allTargets', duration: 0.3, style: 'arcane', width: 0.16, ...st },
    { kind: 'burst', at: 0.2, on: 'allTargets', particles: 'rocks', count: 5, shape: 'ring', radius: 0.8, direction: 'up', speed: 1.6, size: 0.14, ...st },
    { kind: 'flash', at: 0.36, on: 'source', style: 'cross', size: 0.65, duration: 0.14, color: '#F2C14E' },
    { kind: 'burst', at: 0.36, on: 'source', particles: 'hexShards', count: 10, shape: 'ring', radius: 1.2, direction: 'inward', attract: 0.9, life: 0.4, color: '#F2C14E' },
  ],
  sound: { start: spellSound('arcane', 'cast') },
});

/** Silence Assassin: a violet hush strikes the taunt off the defender. */
const SILENCE_ZAP = fx({
  id: 'card.silenceAssassin.cast',
  element: 'shadow',
  impactAt: 0.24,
  duration: 0.7,
  layers: [
    { kind: 'beam', at: 0.2, from: 'source', to: 'allTargets', duration: 0.2, style: 'shadow', width: 0.18, ...st },
    { kind: 'flash', at: 0.24, on: 'allTargets', style: 'ring', size: 0.8, duration: 0.24, color: INK.violet, ...st },
    { kind: 'burst', at: 0.24, on: 'allTargets', particles: 'runes', count: 5, shape: 'token', direction: 'up', speed: 0.6, gravity: 2.5, life: 0.6, color: '#D9B3FF', ...st },
  ],
});

/** Silence Assassin's strike: a shadow slash plus a hush ring. */
const SILENCE_ATTACK = fx({
  id: 'card.silenceAssassin.attack',
  element: 'shadow',
  impactAt: 0,
  duration: 0.5,
  layers: [
    { kind: 'effect', at: 0, on: 'target', effect: 'attack.shadow', element: 'shadow' },
    { kind: 'flash', at: 0.04, on: 'target', style: 'ring', size: 0.9, duration: 0.24, color: INK.violet },
  ],
});

/** Frost Giant / Frost Knight on-hit freeze zap (fast: zapMin 0.22). */
const FROST_HIT_ZAP = fx({
  id: 'chill.frost.zap',
  element: 'frost',
  impactAt: 0.22,
  duration: 0.65,
  layers: [
    { kind: 'beam', at: 0.18, from: 'source', to: 'allTargets', duration: 0.2, style: 'lightning', width: 0.14, branches: 1, ...st },
    { kind: 'flash', at: 0.22, on: 'allTargets', style: 'cross', size: 0.55, duration: 0.12, color: INK.white, ...st },
    { kind: 'burst', at: 0.22, on: 'allTargets', particles: 'snow', count: 12, shape: 'token', direction: 'radial', speed: 1.8, life: 0.7, ...st },
  ],
  sound: { impact: spellSound('frost', 'impact') },
});

/** Freezing Dragon: frost breath sweeps the enemy row. */
const FREEZING_DRAGON = fx({
  id: 'card.freezingDragon.cast',
  element: 'frost',
  impactAt: 0.5,
  duration: 1.15,
  layers: [
    ...charge('frost', { duration: 0.55, scale: 1.1 }),
    { kind: 'castCircle', at: 0.05, on: 'targetSide', duration: 0.85, scale: 2.6, style: 'hex', color: 'core', spin: -0.3 },
    bolt('frost', { at: 0.2, travel: 0.3, scale: 0.8, curve: 0.4 }),
    { kind: 'burst', at: 0.2, on: 'targetSide', particles: 'snow', count: 60, shape: 'disc', radius: 4.4, direction: 'up', orbit: 1.6, speed: 1, life: 1.0, emitFor: 0.35 },
    { kind: 'shockwave', at: 0.44, on: 'targetSide', radius: 5.4, duration: 0.45, color: 'highlight', thickness: 0.08 },
    ...hit('frost', { at: 0.5, lite: true, scale: 0.8 }),
  ],
  sound: { start: spellSound('frost', 'cast'), impact: spellSound('frost', 'aoe') },
});

/** Time Weaver end of turn: clockwork rings heal every friendly character. */
const TIME_WEAVER = fx({
  id: 'card.timeWeaver.cast',
  element: 'arcane',
  impactAt: 0.44,
  duration: 1.0,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.6, scale: 1.0, style: 'star', color: '#57D4FF', spin: -0.25 },
    gift('arcane', { at: 0.1, travel: 0.34, color: '#BDEBFF' }),
    { kind: 'castCircle', at: 0.2, on: 'allTargets', duration: 0.45, scale: 0.6, style: 'rune', color: '#57D4FF', spin: -0.6, ...st, minTier: 'medium' },
    { kind: 'burst', at: 0.44, on: 'allTargets', particles: 'healCrosses', count: 8, shape: 'token', direction: 'up', speed: 1.4, life: 0.8, color: INK.heal, ...st },
    { kind: 'flash', at: 0.44, on: 'allTargets', style: 'glow', size: 0.55, duration: 0.2, color: '#BDEBFF', ...st },
  ],
  sound: { start: spellSound('arcane', 'cast') },
});

/** Mana Benefactor's gift: blue mana sparks spill from the unit (acceptance #30). */
const MANA_BENEFACTOR = fx({
  id: 'card.manaBenefactor.summon',
  element: 'arcane',
  impactAt: 0.24,
  duration: 1.0,
  layers: [
    { kind: 'burst', at: 0.24, on: 'target', particles: 'crystalShards', count: 10, shape: 'token', direction: 'up', speed: 3.4, gravity: 4, life: 0.8, color: INK.mana },
    { kind: 'burst', at: 0.26, on: 'target', particles: 'starMotes', count: 14, shape: 'token', direction: 'up', speed: 2, orbit: 3, life: 1.0, color: '#BDEBFF' },
    { kind: 'castCircle', at: 0.2, on: 'target', duration: 0.6, scale: 0.8, style: 'hex', color: INK.mana, spin: 0.8 },
  ],
});

// ─────────────────────────────────────────────────────────────── epic flair, deaths per element

const FLAIR_PARTICLES: Record<Element, { preset: ParticlePreset; color: ThemeColor }> = {
  fire: { preset: 'embers', color: 'accent' },
  frost: { preset: 'snow', color: 'highlight' },
  lightning: { preset: 'lightningSparks', color: 'core' },
  arcane: { preset: 'runes', color: 'highlight' },
  holy: { preset: 'feathers', color: '#FFF6DA' },
  shadow: { preset: 'smoke', color: '#3B1747' },
  nature: { preset: 'leaves', color: 'core' },
  physical: { preset: 'sparks', color: 'highlight' },
};

/** Element flourish layered on the epic landing (catalogue `summon` of epic units). */
function flair(el: Element): EffectDescriptor {
  const p = FLAIR_PARTICLES[el];
  const slam = 0.24;
  return fx({
    id: `flair.${el}`,
    element: el,
    impactAt: slam,
    duration: 0.9,
    layers: [
      { kind: 'burst', at: 0, on: 'target', particles: p.preset, count: 12, shape: 'ring', radius: 1.1, direction: 'up', orbit: 4, speed: 0.8, life: 0.5, color: p.color, emitFor: 0.2 },
      { kind: 'burst', at: slam, on: 'target', particles: p.preset, count: 14, shape: 'token', direction: 'up', speed: 2.6, life: 0.8, color: p.color },
      { kind: 'shockwave', at: slam, on: 'target', radius: 1.6, duration: 0.36, color: 'core', thickness: 0.1, minTier: 'medium' },
    ],
  });
}

const DEATH_ACCENT: Record<Element, Layers> = {
  fire: [
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'flames', count: 10, shape: 'token', direction: 'up', speed: 2, life: 0.5, ...st },
    { kind: 'decal', at: 0.3, on: 'allTargets', decal: 'scorch', size: 0.9, fadeAfter: 0.8, ...st, minTier: 'medium' },
  ],
  frost: [
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'iceShards', count: 10, shape: 'token', direction: 'radial', speed: 4, life: 0.6, ...st },
    { kind: 'burst', at: 0.32, on: 'allTargets', particles: 'snow', count: 12, shape: 'token', direction: 'up', speed: 1.4, life: 1.0, ...st },
  ],
  lightning: [{ kind: 'burst', at: 0.3, on: 'allTargets', particles: 'lightningSparks', count: 10, shape: 'token', direction: 'random', life: 0.3, ...st }],
  arcane: [{ kind: 'burst', at: 0.3, on: 'allTargets', particles: 'runes', count: 6, shape: 'token', direction: 'up', speed: 1.6, life: 0.8, ...st }],
  holy: [
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'feathers', count: 6, shape: 'token', direction: 'up', speed: 1.6, life: 1.2, ...st },
    { kind: 'column', at: 0.3, on: 'allTargets', duration: 0.5, height: 2.4, radius: 0.4, style: 'light', color: '#FFE7A3', ...st, minTier: 'medium' },
  ],
  shadow: [
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'smoke', count: 8, shape: 'token', direction: 'up', speed: 1, life: 0.8, color: '#3B1747', size: 0.45, ...st },
    { kind: 'burst', at: 0.34, on: 'allTargets', particles: 'skulls', count: 1, shape: 'point', direction: 'up', speed: 1, life: 0.8, size: 0.36, ...st },
  ],
  nature: [{ kind: 'burst', at: 0.3, on: 'allTargets', particles: 'leaves', count: 12, shape: 'token', direction: 'radial', speed: 3, orbit: 3, life: 1.0, ...st }],
  physical: [{ kind: 'burst', at: 0.3, on: 'allTargets', particles: 'dust', count: 10, shape: 'ring', radius: 0.7, direction: 'radial', speed: 2.2, life: 0.7, ...st }],
};

function death(el: Element): EffectDescriptor {
  return fx({ id: `death.${el}`, element: el, impactAt: 0.3, duration: 1.0, layers: [...deathCore(), ...DEATH_ACCENT[el]] });
}

/** Signature deaths of legendaries / epics with a deathrattle. */
const PHOENIX_DEATH = fx({
  id: 'card.phoenix.death',
  element: 'fire',
  impactAt: 0.3,
  duration: 1.1,
  layers: [
    ...deathCore(),
    { kind: 'column', at: 0.3, on: 'allTargets', duration: 0.6, height: 3.2, radius: 0.55, style: 'fire', ...st },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'feathers', count: 10, shape: 'token', direction: 'up', speed: 2.4, life: 1.2, color: '#FFB070', ...st },
    { kind: 'burst', at: 0.32, on: 'allTargets', particles: 'flames', count: 14, shape: 'ring', radius: 0.7, direction: 'up', speed: 2.2, life: 0.6, ...st },
    { kind: 'burst', at: 0.5, on: 'allTargets', particles: 'embers', count: 20, shape: 'token', direction: 'up', speed: 1.4, orbit: 4, gravity: -2, life: 0.9, ...st },
  ],
});

const DRAGON_DEATH = fx({
  id: 'card.fireDragon.death',
  element: 'fire',
  impactAt: 0.3,
  duration: 1.1,
  layers: [
    ...deathCore(),
    ...DEATH_ACCENT.fire,
    { kind: 'shockwave', at: 0.3, on: 'allTargets', radius: 2.0, duration: 0.45, color: 'core', thickness: 0.1, ...st },
    { kind: 'burst', at: 0.4, on: 'allTargets', particles: 'embers', count: 18, shape: 'token', direction: 'up', speed: 3, life: 0.9, ...st },
  ],
});

const SACRED_DRAGON_DEATH = fx({
  id: 'card.sacredDragon.death',
  element: 'holy',
  impactAt: 0.3,
  duration: 1.2,
  layers: [
    ...deathCore(),
    ...DEATH_ACCENT.holy,
    { kind: 'godRays', at: 0.3, on: 'allTargets', duration: 0.8, size: 2.6, rays: 12, color: '#FFE7A3', ...st, minTier: 'medium' },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'feathers', count: 10, shape: 'token', direction: 'up', speed: 2, life: 1.3, ...st },
  ],
});

const CURSED_IMP_DEATH = fx({
  id: 'card.cursedImp.death',
  element: 'shadow',
  impactAt: 0.3,
  duration: 1.0,
  layers: [
    ...deathCore(),
    ...DEATH_ACCENT.shadow,
    { kind: 'castCircle', at: 0.2, on: 'allTargets', duration: 0.6, scale: 0.85, style: 'star', color: INK.blood, spin: -1.5, ...st },
  ],
});

/** Eternal Wanderer: the soul does not shatter away, it streams back up toward the hand. */
const WANDERER_DEATH = fx({
  id: 'card.eternalWanderer.death',
  element: 'shadow',
  impactAt: 0.3,
  duration: 1.1,
  layers: [
    ...deathCore(),
    { kind: 'ribbon', at: 0.3, on: 'allTargets', duration: 0.5, turns: 2, height: 2.4, radius: 0.7, width: 0.18, ramp: 'runeMagenta', runes: true, ...st },
    { kind: 'burst', at: 0.36, on: 'allTargets', particles: 'glowMotes', count: 16, shape: 'token', direction: 'up', speed: 3.4, gravity: -3, life: 0.9, color: INK.magenta, ...st },
  ],
});

/** Arcane Wisp: pops into a coin-gold sparkle (adds The Coin). */
const WISP_DEATH = fx({
  id: 'card.arcaneWisp.death',
  element: 'arcane',
  impactAt: 0.3,
  duration: 1.0,
  layers: [
    ...deathCore(),
    { kind: 'flash', at: 0.34, on: 'allTargets', offset: [0, 0.5, 0], style: 'cross', size: 0.5, duration: 0.14, color: INK.gold, ...st },
    { kind: 'burst', at: 0.34, on: 'allTargets', particles: 'starMotes', count: 12, shape: 'token', direction: 'up', speed: 2.4, life: 0.8, color: INK.gold, ...st },
  ],
});

// ─────────────────────────────────────────────────────────────── legendary signature summons

/**
 * Add-on layers for a legendary's landing (played together with `unit.summon.legendary` at
 * `landAt`; slam at 0.42). Each adds its own theme on top of the shared gold arrival.
 */
function legend(id: string, el: Element, layers: Layers): EffectDescriptor {
  return fx({ id, element: el, impactAt: 0.42, duration: 1.8, layers: [...layers, ...aftermath(el, 'target', 0.62)] });
}

const SLAM = 0.42;

const LEGENDS: EffectDescriptor[] = [
  // Fire Dragon: a dragon-fire comet dives from the sky behind the board, a fire column and a ring of
  // flame race out, the biggest inked ray fan the rules allow.
  legend('card.fireDragon.summon', 'fire', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.25, style: 'rune', color: '#FF7A2E', spin: 0.7 },
    { kind: 'projectile', at: 0.04, from: 'target', offset: [-3.2, 5.5, -2.4], to: 'target', travel: 0.38, arc: 0.6, curve: 1.2, model: 'orb', trail: 'ribbon', trailRamp: 'fire', trailWidth: 0.7, scale: 2.2, ease: 'accelerate', color: '#FFB347' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 22, size: 1.76, duration: 0.25, color: '#FFC24A' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.5, duration: 0.2, color: '#FF7A2E' },
    { kind: 'column', at: SLAM, on: 'target', duration: 0.7, height: 4.2, radius: 0.8, style: 'fire' },
    { kind: 'shockwave', at: SLAM, on: 'target', radius: 2.4, duration: 0.45, thickness: 0.16, color: '#FF7A2E' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'flames', count: 26, shape: 'ring', radius: 1.1, direction: 'radial', speed: 3.2, life: 0.6, size: 0.55 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'embers', count: 40, shape: 'token', direction: 'up', speed: 5, spread: 40, gravity: 2, life: 1.2 },
    { kind: 'decal', at: SLAM, on: 'target', decal: 'scorch', size: 1.5, fadeAfter: 1.0 },
  ]),
  // Freezing Dragon: a blizzard spirals in, three icicles spear down from the sky, an ice snap
  // cross and an upright frost ring.
  legend('card.freezingDragon.summon', 'frost', [
    { kind: 'decal', at: 0.1, on: 'target', decal: 'frost', size: 2.0, fadeAfter: 1.2 },
    { kind: 'burst', at: 0, on: 'target', particles: 'snow', count: 40, shape: 'ring', radius: 2.2, direction: 'inward', orbit: 3, attract: 0.6, life: 0.6, emitFor: 0.35 },
    { kind: 'projectile', at: 0.1, from: 'target', offset: [-1.4, 5, -0.6], to: 'target', travel: 0.3, arc: 0, model: 'shard', trail: 'sparks', scale: 1.8, ease: 'accelerate', color: '#CFF6FF' },
    { kind: 'projectile', at: 0.16, from: 'target', offset: [1.5, 5, -0.4], to: 'target', travel: 0.26, arc: 0, model: 'shard', trail: 'sparks', scale: 1.5, ease: 'accelerate', color: '#CFF6FF' },
    { kind: 'projectile', at: 0.2, from: 'target', offset: [0.1, 5.5, 0.6], to: 'target', travel: 0.22, arc: 0, model: 'shard', trail: 'sparks', scale: 2.0, ease: 'accelerate', color: '#E8FDFF' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'cross', size: 1.7, duration: 0.2, color: INK.white },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 18, size: 1.6, duration: 0.24, color: '#A8ECFF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'iceShards', count: 24, direction: 'radial', speed: 6, life: 0.8 },
    { kind: 'column', at: SLAM, on: 'target', duration: 0.7, height: 4, radius: 0.75, style: 'frost' },
    { kind: 'shockwave', at: SLAM, on: 'target', radius: 2.4, duration: 0.5, color: 'highlight', style: 'upright', thickness: 0.08, minTier: 'medium' },
  ]),
  // Sacred Dragon: a lance of holy light from the sky, a gold ray fan, god-rays and a feather storm.
  legend('card.sacredDragon.summon', 'holy', [
    { kind: 'beam', at: SLAM - 0.1, from: 'target', offset: [0, 7, -0.5], to: 'target', duration: 0.45, style: 'holy', width: 0.95 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 20, size: 1.76, duration: 0.25, color: '#FFE58A' },
    { kind: 'godRays', at: SLAM, on: 'target', duration: 1.35, size: 4.0, rays: 16, color: '#FFF1C2', minTier: 'medium' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'feathers', count: 26, shape: 'token', direction: 'up', speed: 3.2, life: 1.6, color: '#FFF6DA' },
    { kind: 'decal', at: SLAM, on: 'target', decal: 'holyGlyph', size: 2.0, fadeAfter: 1.2, color: INK.gold },
  ]),
  // Phoenix: two flame wings sweep in from either side and fold together, then the rebirth column.
  legend('card.phoenix.summon', 'fire', [
    { kind: 'projectile', at: 0.02, from: 'target', offset: [-2.6, 0.6, 0.4], to: 'target', travel: 0.4, arc: 2.2, curve: -1.4, model: 'orb', trail: 'ribbon', trailRamp: 'fire', trailWidth: 0.55, scale: 1.3, ease: 'decelerate' },
    { kind: 'projectile', at: 0.02, from: 'target', offset: [2.6, 0.6, 0.4], to: 'target', travel: 0.4, arc: 2.2, curve: 1.4, model: 'orb', trail: 'ribbon', trailRamp: 'fire', trailWidth: 0.55, scale: 1.3, ease: 'decelerate' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 16, size: 1.6, duration: 0.24, color: '#FFB070' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'feathers', count: 22, shape: 'ring', radius: 0.9, direction: 'radial', speed: 3.8, gravity: -1, life: 1.3, color: '#FFB070' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'flames', count: 20, shape: 'ring', radius: 1.0, direction: 'up', speed: 2.4, life: 0.6 },
    { kind: 'column', at: SLAM, on: 'target', duration: 0.6, height: 3.6, radius: 0.65, style: 'fire' },
  ]),
  // Cursed Imp: a violet "poof" with a cackle of skulls circling the token.
  legend('card.cursedImp.summon', 'shadow', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.0, scale: 1.1, style: 'star', color: INK.blood, spin: -1 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.45, duration: 0.2, color: '#B678FF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'smoke', count: 12, shape: 'ring', radius: 0.9, direction: 'radial', speed: 2, life: 0.8, color: '#3B1747', size: 0.5 },
    { kind: 'burst', at: SLAM + 0.05, on: 'target', particles: 'skulls', count: 5, shape: 'ring', radius: 0.9, direction: 'up', orbit: 5, speed: 1.2, life: 1.1, size: 0.36 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'glowMotes', count: 14, shape: 'token', direction: 'random', speed: 3, life: 0.6, color: '#9BFF6E' },
  ]),
  // Divine Squire: a sword of light drops from the sky and the shield snaps on.
  legend('card.divineSquire.summon', 'holy', [
    { kind: 'beam', at: SLAM - 0.12, from: 'target', offset: [0, 6, 0], to: 'target', duration: 0.3, style: 'holy', width: 0.4 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'cross', size: 1.6, duration: 0.22, color: INK.white },
    { kind: 'overlay', at: SLAM + 0.1, on: 'target', overlay: 'divineShield', action: 'gain' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'hexShards', count: 14, shape: 'ring', radius: 1.0, direction: 'up', speed: 1.4, life: 0.8, color: INK.goldPale },
  ]),
  // Mystic Chronicler: a ring of runes orbits like turning pages, then they fly up as a script.
  legend('card.mysticChronicler.summon', 'arcane', [
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.6, turns: 3, height: 2.4, radius: 1.1, width: 0.22, ramp: 'arcane', runes: true },
    { kind: 'burst', at: 0.04, on: 'target', particles: 'runes', count: 12, shape: 'ring', radius: 1.2, direction: 'inward', orbit: 4, attract: 0.4, speed: 0.4, life: 0.5, size: 0.3, emitFor: 0.3 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 12, size: 1.4, duration: 0.22, color: '#D9A6FF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'runes', count: 18, shape: 'token', direction: 'up', speed: 2, orbit: 3, life: 1.2 },
  ]),
  // Spirit Guardian: wisps circle in, a pale spirit pillar rises and the shield forms.
  legend('card.spiritGuardian.summon', 'holy', [
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 20, shape: 'ring', radius: 1.4, direction: 'up', orbit: 3, speed: 0.6, life: 0.8, color: '#E9FFF7', emitFor: 0.4 },
    { kind: 'column', at: SLAM - 0.05, on: 'target', duration: 0.6, height: 3.6, radius: 0.55, style: 'light', color: '#D9FFF4' },
    { kind: 'shockwave', at: SLAM, on: 'target', style: 'upright', radius: 1.6, duration: 0.4, thickness: 0.07, color: '#BFFFF0' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'glowMotes', count: 12, shape: 'ring', radius: 0.6, direction: 'up', orbit: 5, speed: 1.6, life: 1.0, color: '#BFFFF0' },
    { kind: 'overlay', at: SLAM + 0.1, on: 'target', overlay: 'divineShield', action: 'gain' },
  ]),
  // Zoxus: a whirlwind of leaves, a green inked burst, thorny cracks and the shield.
  legend('card.zoxus.summon', 'nature', [
    { kind: 'burst', at: 0, on: 'target', particles: 'leaves', count: 24, shape: 'ring', radius: 1.4, direction: 'inward', orbit: 5, attract: 0.6, life: 0.6, emitFor: 0.3 },
    { kind: 'ribbon', at: 0.02, on: 'target', duration: 0.4, turns: 3, height: 2.2, radius: 0.9, width: 0.2, ramp: 'nature', runes: false },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.5, duration: 0.2, color: '#8CF06E' },
    { kind: 'decal', at: SLAM, on: 'target', decal: 'crack', size: 1.8, fadeAfter: 1.0, color: '#6CF79A' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'leaves', count: 20, shape: 'token', direction: 'radial', speed: 3.4, orbit: 3, life: 1.1 },
    { kind: 'overlay', at: SLAM + 0.1, on: 'target', overlay: 'divineShield', action: 'gain' },
  ]),
  // Blood Cultist: blood drops are drawn into a pentagram, a blood-red ray fan and pillar.
  legend('card.bloodCultist.summon', 'shadow', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.3, style: 'star', color: INK.blood, spin: -0.8 },
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 24, shape: 'ring', radius: 1.8, direction: 'inward', attract: 0.9, life: 0.4, color: INK.blood, emitFor: 0.3 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 16, size: 1.6, duration: 0.24, color: '#FF5A6E' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'skulls', count: 3, shape: 'ring', radius: 0.8, direction: 'up', speed: 1.4, life: 1.0, size: 0.38 },
    { kind: 'column', at: SLAM, on: 'target', duration: 0.6, height: 3.4, radius: 0.6, style: 'shadow', color: '#FF5A6E' },
  ]),
  // Silence Assassin: smoke swirls, an X slash flares across the token, a hush ring, gone in smoke.
  legend('card.silenceAssassin.summon', 'shadow', [
    { kind: 'burst', at: 0, on: 'target', particles: 'smoke', count: 16, shape: 'ring', radius: 1.1, direction: 'up', orbit: 4, speed: 0.6, life: 0.8, color: '#3B1747', size: 0.5, emitFor: 0.4 },
    { kind: 'beam', at: SLAM - 0.06, from: 'target', offset: [-1.3, 0.5, -1.0], to: 'target', duration: 0.14, style: 'shadow', width: 0.22, color: '#E9D2FF' },
    { kind: 'beam', at: SLAM - 0.02, from: 'target', offset: [1.3, 0.5, -1.0], to: 'target', duration: 0.14, style: 'shadow', width: 0.22, color: '#E9D2FF' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'cross', size: 1.5, duration: 0.18, color: '#E9D2FF' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'ring', size: 1.0, duration: 0.3, color: INK.violet },
    { kind: 'burst', at: SLAM + 0.04, on: 'target', particles: 'smoke', count: 8, shape: 'ring', radius: 0.5, direction: 'radial', speed: 2.4, life: 0.6, color: '#2A1238', size: 0.45 },
  ]),
  // Arcane Berserker: an arcane bolt from the sky, a rage-red ray fan and flying stone.
  legend('card.arcaneBerserker.summon', 'arcane', [
    { kind: 'beam', at: SLAM - 0.08, from: 'target', offset: [0.4, 6, -0.3], to: 'target', duration: 0.24, style: 'arcane', width: 0.36 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 18, size: 1.7, duration: 0.24, color: '#FF7AB8' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'lightningSparks', count: 16, shape: 'token', direction: 'random', life: 0.4, color: '#E9D2FF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'rocks', count: 12, shape: 'ring', radius: 0.8, direction: 'radial', speed: 5, gravity: 9, size: 0.22, color: '#6A6F96' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'starMotes', count: 20, shape: 'token', direction: 'radial', speed: 4, life: 0.8 },
  ]),
  // Elendralis: a blossom ribbon, pink petals and green-gold god-rays.
  legend('card.elendralis.summon', 'nature', [
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.45, turns: 2.4, height: 2.4, radius: 1.1, width: 0.22, ramp: 'nature', runes: true },
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.1, scale: 1.2, style: 'holy', color: '#9BFFB8', spin: 0.3 },
    { kind: 'godRays', at: SLAM, on: 'target', duration: 1.0, size: 2.8, rays: 12, color: '#E6FFC2', minTier: 'medium' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'leaves', count: 22, shape: 'token', direction: 'up', speed: 3, orbit: 3, life: 1.3, color: '#FFB3D9' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'leaves', count: 12, shape: 'token', direction: 'up', speed: 2.4, orbit: -3, life: 1.3 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'glowMotes', count: 16, shape: 'token', direction: 'up', speed: 1.6, life: 1.2, color: '#C8FFB0' },
  ]),
  // Wise Oracle: a thin blue sight-line from the sky, two ripples of foresight and orbiting stars.
  legend('card.wiseOracle.summon', 'arcane', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.3, style: 'star', color: '#57D4FF', spin: 0.2 },
    { kind: 'beam', at: SLAM - 0.1, from: 'target', offset: [0, 6, 0], to: 'target', duration: 0.4, style: 'arcane', width: 0.24, color: '#BDEBFF' },
    { kind: 'shockwave', at: SLAM, on: 'target', style: 'upright', radius: 1.5, duration: 0.4, thickness: 0.06, color: '#BDEBFF' },
    { kind: 'shockwave', at: SLAM + 0.18, on: 'target', style: 'upright', radius: 2.0, duration: 0.45, thickness: 0.05, color: '#57D4FF', minTier: 'medium' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'starMotes', count: 26, shape: 'token', direction: 'up', speed: 2.4, orbit: 2, life: 1.3, color: '#BDEBFF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'runes', count: 10, shape: 'ring', radius: 1.2, direction: 'up', speed: 1, life: 1.2 },
  ]),
  // Chaos Lord: two magenta lightning strikes from a torn sky, cracks, skulls and a shadow pillar.
  legend('card.chaosLord.summon', 'shadow', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.4, style: 'star', color: INK.magenta, spin: -1.6 },
    { kind: 'beam', at: SLAM - 0.06, from: 'target', offset: [-1.2, 6, -0.6], to: 'target', duration: 0.22, style: 'lightning', width: 0.5, branches: 4, color: '#FF9BEA' },
    { kind: 'beam', at: SLAM + 0.04, from: 'target', offset: [1.4, 6, -0.4], to: 'target', duration: 0.18, style: 'lightning', width: 0.34, branches: 3, color: '#D9B3FF' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 18, size: 1.7, duration: 0.24, color: '#FF7AE0' },
    { kind: 'decal', at: SLAM, on: 'target', decal: 'crack', size: 2.0, fadeAfter: 1.2, color: INK.magenta },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'skulls', count: 4, shape: 'ring', radius: 1.0, direction: 'up', speed: 1.8, life: 1.0, size: 0.42 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'lightningSparks', count: 14, shape: 'token', direction: 'random', life: 0.4, color: '#FF9BEA' },
    { kind: 'column', at: SLAM, on: 'target', duration: 0.6, height: 3.6, radius: 0.7, style: 'shadow' },
  ]),
  // Mana Leech: three streams of mana crystals are sucked in from around the board.
  legend('card.manaLeech.summon', 'arcane', [
    { kind: 'projectile', at: 0.0, from: 'target', offset: [-2.8, 0.6, 0.2], to: 'target', travel: 0.38, arc: 1.2, curve: 0.8, model: 'shard', trail: 'sparks', scale: 1.2, color: INK.mana },
    { kind: 'projectile', at: 0.03, from: 'target', offset: [2.8, 0.6, 0.2], to: 'target', travel: 0.36, arc: 1.2, curve: -0.8, model: 'shard', trail: 'sparks', scale: 1.2, color: INK.mana },
    { kind: 'projectile', at: 0.06, from: 'target', offset: [0, 0.6, -2.6], to: 'target', travel: 0.34, arc: 1.6, model: 'shard', trail: 'sparks', scale: 1.2, color: INK.mana },
    { kind: 'burst', at: 0, on: 'target', particles: 'crystalShards', count: 16, shape: 'ring', radius: 1.6, direction: 'inward', attract: 0.8, life: 0.45, color: INK.mana, emitFor: 0.3 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.4, duration: 0.2, color: '#8FD8FF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'starMotes', count: 20, shape: 'token', direction: 'up', speed: 2.6, life: 1.1, color: '#BDEBFF' },
  ]),
  // Twilight Guardian: dusk and dawn ribbons twist against each other, a violet-gold burst.
  legend('card.twilightGuardian.summon', 'holy', [
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.45, turns: 2, height: 2.4, radius: 1.1, width: 0.22, ramp: 'runeMagenta', runes: true },
    { kind: 'ribbon', at: 0.05, on: 'target', duration: 0.42, turns: 2, height: 2.4, radius: 1.0, width: 0.2, ramp: 'shieldGold', runes: true, direction: 'down' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 16, size: 1.6, duration: 0.24, color: '#D9B3FF' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.0, duration: 0.18, color: '#FFE58A' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'starMotes', count: 22, shape: 'token', direction: 'up', speed: 2.6, life: 1.2, color: '#D9B3FF' },
  ]),
  // Ancient Protector: a golden hex dome closes over the token and the shield sets.
  legend('card.ancientProtector.summon', 'holy', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.35, style: 'hex', color: INK.gold, spin: 0.2 },
    { kind: 'shockwave', at: SLAM - 0.04, on: 'target', style: 'dome', radius: 1.3, duration: 0.5, thickness: 0.1, color: '#FFE58A' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 12, size: 1.5, duration: 0.22, color: '#FFE58A' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'hexShards', count: 22, shape: 'ring', radius: 1.2, direction: 'up', speed: 1.4, life: 1.0, color: INK.goldPale },
    { kind: 'overlay', at: SLAM + 0.1, on: 'target', overlay: 'divineShield', action: 'gain' },
  ]),
  // Time Weaver: counter-turning clock circles, a ribbon that runs backwards, motes orbiting in reverse.
  legend('card.timeWeaver.summon', 'arcane', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.4, scale: 1.6, style: 'star', color: '#57D4FF', spin: -0.15 },
    { kind: 'castCircle', at: 0.05, on: 'target', duration: 1.3, scale: 1.0, style: 'rune', color: INK.gold, spin: 0.6 },
    { kind: 'ribbon', at: 0.05, on: 'target', duration: 0.42, turns: 3, height: 2.2, radius: 0.95, width: 0.18, ramp: 'arcane', runes: true, direction: 'down' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 12, size: 1.5, duration: 0.22, color: '#BDEBFF' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'glowMotes', count: 24, shape: 'ring', radius: 1.4, direction: 'up', orbit: -3, speed: 0.6, life: 1.2, color: '#BDEBFF' },
  ]),
  // Legion Commander: a volley of arrows lands around the commander, a rally ring sweeps the side.
  legend('card.legionCommander.summon', 'physical', [
    { kind: 'castCircle', at: 0, on: 'targetSide', duration: 1.2, scale: 2.8, style: 'hex', color: '#FF8A4C', spin: 0.3 },
    { kind: 'projectile', at: 0.06, from: 'target', offset: [-1.6, 5, -2.5], to: 'target', travel: 0.32, arc: 0.4, model: 'arrow', trail: 'sparks', scale: 1.4, color: '#FFD08A' },
    { kind: 'projectile', at: 0.1, from: 'target', offset: [0.4, 5.2, -2.6], to: 'target', travel: 0.3, arc: 0.4, model: 'arrow', trail: 'sparks', scale: 1.4, color: '#FFD08A' },
    { kind: 'projectile', at: 0.14, from: 'target', offset: [1.8, 5, -2.4], to: 'target', travel: 0.28, arc: 0.4, model: 'arrow', trail: 'sparks', scale: 1.4, color: '#FFD08A' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 16, size: 1.6, duration: 0.24, color: '#FFD08A' },
    { kind: 'shockwave', at: SLAM, on: 'targetSide', radius: 5.5, duration: 0.6, color: '#FFB070', thickness: 0.06 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'sparks', count: 24, shape: 'token', direction: 'up', speed: 6, spread: 30, gravity: 4, life: 0.7, color: '#FFD08A' },
    { kind: 'burst', at: SLAM, on: 'targetSide', particles: 'dust', count: 30, shape: 'disc', radius: 4, direction: 'up', speed: 1.4, life: 0.8 },
  ]),
  // Ancient Colossus: the ground breaks open, a stone-coloured inked burst and two quake rings.
  legend('card.ancientColossus.summon', 'nature', [
    { kind: 'decal', at: SLAM, on: 'target', decal: 'crack', size: 2.4, fadeAfter: 1.3, color: '#C8FFB0' },
    { kind: 'flash', at: SLAM, on: 'target', style: 'starburst', size: 1.76, duration: 0.22, color: '#D9D2C0' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'rocks', count: 30, shape: 'ring', radius: 1.0, direction: 'up', speed: 5, size: 0.24 },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'dust', count: 30, shape: 'ring', radius: 1.2, direction: 'radial', speed: 3.4, life: 1.0 },
    { kind: 'shockwave', at: SLAM + 0.1, on: 'target', radius: 3.4, duration: 0.6, color: INK.stone, thickness: 0.1 },
    { kind: 'shockwave', at: SLAM + 0.3, on: 'target', radius: 2.4, duration: 0.5, color: INK.stone, thickness: 0.08, minTier: 'medium' },
  ]),
  // Radiant Protector: a sun disc — god-rays, a holy sun circle and a gold ray fan — then the shield.
  legend('card.radiantProtector.summon', 'holy', [
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.4, style: 'holy', color: INK.gold, spin: 0.25 },
    { kind: 'flash', at: SLAM, on: 'target', style: 'rays', rays: 24, size: 1.76, duration: 0.25, color: '#FFE58A' },
    { kind: 'godRays', at: SLAM, on: 'target', duration: 1.2, size: 3.2, rays: 18, color: '#FFF1C2', minTier: 'medium' },
    { kind: 'overlay', at: SLAM + 0.1, on: 'target', overlay: 'divineShield', action: 'gain' },
    { kind: 'burst', at: SLAM, on: 'target', particles: 'starMotes', count: 20, shape: 'token', direction: 'up', speed: 3, life: 1.1, color: INK.goldPale },
  ]),
  legend('card.phoenixHatchling.summon', 'fire', [
    { kind: 'burst', at: 0, on: 'target', particles: 'embers', count: 20, shape: 'ring', radius: 0.9, direction: 'inward', orbit: 4, attract: 0.7, life: 0.4, emitFor: 0.1 },
    { kind: 'burst', at: 0.12, on: 'target', particles: 'feathers', count: 10, shape: 'token', direction: 'up', speed: 2.4, life: 1.0, color: '#FFB070' },
    { kind: 'flash', at: 0.12, on: 'target', style: 'starburst', size: 0.7, duration: 0.16, color: 'accent' },
  ]),
];

// The hatchling is a token (slam 0.12): retime its descriptor.
const hatchling = LEGENDS.find((e) => e.id === 'card.phoenixHatchling.summon');
if (hatchling) Object.assign(hatchling, { impactAt: 0.12, duration: 1.0 });

export const effects: EffectDescriptor[] = [
  FIREBLAST,
  LESSER_HEAL,
  PROTECT,
  BATTLE_COMMAND,
  FROST_NOVA,
  chill(),
  FROST_HIT_ZAP,
  healTransfer('heal.transfer', 'holy', false),
  healTransfer('heal.transfer.big', 'holy', true),
  healTransfer('heal.transfer.nature', 'nature', false),
  DRAIN,
  CURSE,
  shieldGive(),
  buffWave('buff.wave.nature', 'nature'),
  buffWave('buff.wave.physical', 'physical'),
  TAUNT_COLLECTOR,
  SILENCE_ZAP,
  SILENCE_ATTACK,
  FREEZING_DRAGON,
  TIME_WEAVER,
  MANA_BENEFACTOR,
  ...ELEMENTS.map(flair),
  ...ELEMENTS.map(death),
  PHOENIX_DEATH,
  DRAGON_DEATH,
  SACRED_DRAGON_DEATH,
  CURSED_IMP_DEATH,
  WANDERER_DEATH,
  WISP_DEATH,
  ...LEGENDS,
];

