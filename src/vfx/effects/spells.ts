import type { EffectDescriptor } from '../types';
import { aimSignature, AREA_STAGGER, bless, bolt, charge, dice, fateMark, fx, gift, HARMED, HELPED, hit, INK, n, only, spellSound } from './kit';

/**
 * Signature spells (catalogue `cast` ids). The director plays a spell's cast effect at `castAt`
 * with every aimed target; the first hit must land at `impactAt`, later targets
 * `AREA_STAGGER` apart. Every element hit is outcome-gated (struck / killing blow / shield
 * deflect / fizzle); spells whose targets get different outcomes (Holy Nova, Holy Strike, Soothing
 * Return) split harm and help with `when`.
 */

const st = { stagger: AREA_STAGGER };

// ─────────────────────────────────────────────────────────────── fire

/** The hero effect of the reference: magenta rune circle, ember swirl, comet with the magenta rune ribbon, inked orange starburst. */
const FIREBALL = fx({
  id: 'spell.fireball',
  element: 'fire',
  impactAt: 0.64,
  duration: 1.2,
  layers: [
    ...charge('fire', { duration: 0.75, scale: 1.1 }),
    { kind: 'burst', at: 0, on: 'source', particles: 'embers', count: 16, shape: 'ring', radius: 0.9, direction: 'up', orbit: 5, speed: 1.2, life: 0.4, emitFor: 0.16 },
    { kind: 'flash', at: 0.16, on: 'source', offset: [0, 0.6, 0], style: 'glow', size: 0.55, duration: 0.14, color: 'accent' },
    bolt('fire', { at: 0.18, travel: 0.46, scale: 0.72, arc: 1.9, curve: 0.9 }),
    ...hit('fire', { at: 0.64, scale: 1.25 }),
    // The reference hit radiates: a short burst of thin golden rays behind the starburst.
    { kind: 'godRays', at: 0.64, on: 'allTargets', duration: 0.32, size: 1.45, rays: 18, color: '#FFB347', ...st, when: ['damage', 'lethal'] },
    { kind: 'burst', at: 0.66, on: 'allTargets', particles: 'flames', count: 8, shape: 'ring', radius: 0.6, direction: 'up', speed: 1.8, life: 0.45, size: 0.4, ...st, minTier: 'medium' },
  ],
  sound: { start: spellSound('fire', 'cast'), impact: spellSound('fire', 'impact') },
});

/** A meteor: a red warning sigil under the target, then a burning rock falls from the sky. */
const HELLFIRE = fx({
  id: 'spell.hellfire',
  element: 'fire',
  impactAt: 0.78,
  duration: 1.45,
  layers: [
    ...charge('fire', { duration: 0.85, scale: 1.2 }),
    { kind: 'castCircle', at: 0.05, on: 'allTargets', duration: 0.95, scale: 1.0, style: 'rune', color: '#FF4D2E', spin: -1.2, ...st },
    { kind: 'light', at: 0.1, on: 'allTargets', duration: 0.7, radius: 1.3, intensity: 0.5, color: '#FF6A2E', ...st, minTier: 'high' },
    bolt('fire', { at: 0.3, from: 'allTargets', to: 'allTargets', offset: [-2.4, 9, 2.2], travel: 0.48, scale: 2.0, arc: 0.4, curve: 0 }),
    ...hit('fire', { at: 0.78, scale: 1.35, lite: true }),
    { kind: 'column', at: 0.78, on: 'allTargets', duration: 0.5, height: 3.0, radius: 0.6, style: 'fire', ...st, minTier: 'medium' },
    { kind: 'burst', at: 0.78, on: 'allTargets', particles: 'rocks', count: 10, direction: 'up', speed: 5, size: 0.2, ...st },
    { kind: 'shockwave', at: 0.8, on: 'allTargets', radius: 2.2, duration: 0.45, color: 'accent', thickness: 0.1, ...st, minTier: 'medium' },
  ],
  sound: { start: spellSound('fire', 'cast'), impact: spellSound('fire', 'aoe') },
});

/** A rolling wall of fire across the enemy row. */
const INFERNO_WAVE = fx({
  id: 'spell.infernoWave',
  element: 'fire',
  impactAt: 0.5,
  duration: 1.2,
  layers: [
    ...charge('fire', { duration: 0.6 }),
    { kind: 'castCircle', at: 0.05, on: 'targetSide', duration: 0.8, scale: 2.6, style: 'rune', color: INK.magenta, spin: 0.5 },
    { kind: 'burst', at: 0.3, on: 'targetSide', particles: 'flames', count: 46, shape: 'disc', radius: 4.2, direction: 'up', speed: 2.2, life: 0.5, size: 0.55, emitFor: 0.3 },
    { kind: 'burst', at: 0.35, on: 'targetSide', particles: 'embers', count: 40, shape: 'disc', radius: 4.2, direction: 'up', speed: 3, life: 0.7, emitFor: 0.25, minTier: 'medium' },
    { kind: 'shockwave', at: 0.4, on: 'targetSide', radius: 5.2, duration: 0.45, color: 'core', thickness: 0.1 },
    ...hit('fire', { at: 0.5, lite: true }),
    { kind: 'column', at: 0.48, on: 'allTargets', duration: 0.4, height: 2.0, radius: 0.5, style: 'fire', ...st, minTier: 'high' },
  ],
  sound: { start: spellSound('fire', 'cast'), impact: spellSound('fire', 'aoe') },
});

/** Explosive Trap: a magenta trap rune flares under every attacker, then fire erupts from it. */
const EXPLOSIVE_TRAP = fx({
  id: 'spell.explosiveTrap',
  element: 'fire',
  impactAt: 0.32,
  duration: 0.95,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.45, scale: 0.85, style: 'star', color: INK.magenta, spin: 2, ...st },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'flames', count: 10, shape: 'disc', radius: 0.6, direction: 'up', speed: 2.6, life: 0.45, ...st },
    ...hit('fire', { at: 0.32, lite: true, scale: 0.95 }),
  ],
  sound: { impact: spellSound('fire', 'aoe') },
});

// ─────────────────────────────────────────────────────────────── frost

const FROSTBOLT = fx({
  id: 'spell.frostbolt',
  element: 'frost',
  impactAt: 0.48,
  duration: 1.1,
  layers: [
    ...charge('frost', { duration: 0.55, scale: 1.05 }),
    { kind: 'burst', at: 0, on: 'source', particles: 'snow', count: 14, shape: 'ring', radius: 1.0, direction: 'up', orbit: 3, speed: 0.6, life: 0.4, emitFor: 0.14 },
    bolt('frost', { at: 0.16, travel: 0.32, scale: 1.35 }),
    bolt('frost', { at: 0.19, travel: 0.31, scale: 0.7, curve: 0.6, minTier: 'medium' }),
    ...hit('frost', { at: 0.48, scale: 1.2 }),
  ],
  sound: { start: spellSound('frost', 'cast'), impact: spellSound('frost', 'impact') },
});

const GLACIAL_BURST = fx({
  id: 'spell.glacialBurst',
  element: 'frost',
  impactAt: 0.45,
  duration: 1.15,
  layers: [
    ...charge('frost', { duration: 0.55 }),
    { kind: 'castCircle', at: 0.05, on: 'targetSide', duration: 0.85, scale: 2.6, style: 'hex', color: 'core', spin: -0.3 },
    { kind: 'burst', at: 0.1, on: 'targetSide', particles: 'snow', count: 70, shape: 'disc', radius: 4.4, direction: 'up', orbit: 1.6, speed: 1, life: 1.0, emitFor: 0.35 },
    { kind: 'shockwave', at: 0.38, on: 'targetSide', radius: 5.4, duration: 0.45, color: 'highlight', thickness: 0.08 },
    ...hit('frost', { at: 0.45, lite: true, scale: 0.85 }),
  ],
  sound: { start: spellSound('frost', 'cast'), impact: spellSound('frost', 'aoe') },
});

// ─────────────────────────────────────────────────────────────── lightning

/** A forked bolt from the sky onto the target, called down from the caster's circle. */
const LIGHTNING_BOLT = fx({
  id: 'spell.lightningBolt',
  element: 'lightning',
  impactAt: 0.32,
  duration: 0.85,
  layers: [
    ...charge('lightning', { duration: 0.42, scale: 1.05 }),
    { kind: 'burst', at: 0, on: 'source', particles: 'lightningSparks', count: 10, shape: 'sphere', radius: 0.7, direction: 'random', life: 0.2, emitFor: 0.26 },
    // The strike reads on screen from the caster (an enemy target sits at the top edge, where a bolt
    // from straight above would start off-frame): a thin leader, then the thick forked main bolt,
    // a re-strike, and a short sky fork just above the target.
    { kind: 'beam', at: 0.14, from: 'source', to: 'allTargets', duration: 0.1, style: 'lightning', width: 0.1, branches: 1, ...st, minTier: 'medium' },
    { kind: 'beam', at: 0.29, from: 'source', to: 'allTargets', duration: 0.26, style: 'lightning', width: 0.55, branches: 5, ...st },
    { kind: 'beam', at: 0.36, from: 'source', to: 'allTargets', duration: 0.14, style: 'lightning', width: 0.3, branches: 2, color: INK.white, ...st, minTier: 'medium' },
    { kind: 'beam', at: 0.3, from: 'allTargets', offset: [0.5, 2.4, 1.0], to: 'allTargets', duration: 0.22, style: 'lightning', width: 0.32, branches: 3, ...st },
    ...hit('lightning', { at: 0.32, scale: 1.2 }),
  ],
  sound: { start: spellSound('lightning', 'cast'), impact: spellSound('lightning', 'impact') },
});

// ─────────────────────────────────────────────────────────────── arcane

/** One of the three random arrows (played per hit, single target). */
const MAGIC_ARROWS = fx({
  id: 'spell.magicArrows',
  element: 'arcane',
  impactAt: 0.4,
  duration: 0.85,
  layers: [
    ...dice({ duration: 0.16 }),
    bolt('arcane', { at: 0.12, travel: 0.28, random: true, scale: 0.9 }),
    ...fateMark({ at: 0.2 }),
    ...hit('arcane', { at: 0.4, scale: 0.75 }),
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'impact') },
});

const ARCANE_EXPLOSION = fx({
  id: 'spell.arcaneExplosion',
  element: 'arcane',
  impactAt: 0.42,
  duration: 1.0,
  layers: [
    ...charge('arcane', { duration: 0.5 }),
    { kind: 'castCircle', at: 0.05, on: 'targetSide', duration: 0.7, scale: 2.5, style: 'star', color: 'core', spin: 0.8 },
    { kind: 'burst', at: 0.1, on: 'targetSide', particles: 'runes', count: 18, shape: 'ring', radius: 4, direction: 'inward', attract: 0.4, orbit: 1.2, life: 0.4, emitFor: 0.2 },
    { kind: 'shockwave', at: 0.36, on: 'targetSide', radius: 5.0, duration: 0.4, color: 'accent', thickness: 0.08 },
    ...hit('arcane', { at: 0.42, lite: true, scale: 0.8 }),
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'aoe') },
});

/** Everything on the board is struck by arcane bolts from a sky-wide star sigil (signature). */
const ARCANE_STORM = fx({
  id: 'spell.arcaneStorm',
  element: 'arcane',
  impactAt: 0.55,
  duration: 1.35,
  layers: [
    ...charge('arcane', { duration: 0.6, scale: 1.2 }),
    { kind: 'castCircle', at: 0, on: 'boardCenter', duration: 1.1, scale: 4.2, style: 'star', color: 'core', spin: 0.35 },
    { kind: 'castCircle', at: 0.1, on: 'boardCenter', duration: 0.9, scale: 2.6, style: 'rune', color: 'accent', spin: -0.7, minTier: 'medium' },
    { kind: 'burst', at: 0.05, on: 'boardCenter', particles: 'runes', count: 30, shape: 'ring', radius: 5.5, direction: 'up', orbit: 1.4, speed: 1.2, life: 0.8, emitFor: 0.4 },
    { kind: 'beam', at: 0.5, from: 'allTargets', offset: [0.3, 7, -0.2], to: 'allTargets', duration: 0.26, style: 'arcane', width: 0.34, ...st },
    ...hit('arcane', { at: 0.55, lite: true, scale: 1.05 }),
    { kind: 'shockwave', at: 0.55, on: 'boardCenter', radius: 8, duration: 0.6, color: 'accent', thickness: 0.06 },
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'aoe') },
});

/** Mass Dispel: a silencing ring sweeps the board, glyphs fall from every minion. */
const MASS_DISPEL = fx({
  id: 'spell.massDispel',
  element: 'arcane',
  impactAt: 0.42,
  duration: 1.0,
  layers: [
    ...charge('arcane', { duration: 0.5 }),
    { kind: 'castCircle', at: 0.05, on: 'boardCenter', duration: 0.7, scale: 3.4, style: 'rune', color: INK.violet, spin: -0.6 },
    { kind: 'shockwave', at: 0.3, on: 'boardCenter', radius: 8, duration: 0.5, color: INK.violet, thickness: 0.06 },
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'ring', size: 0.7, duration: 0.24, color: INK.violet, ...st },
    { kind: 'burst', at: 0.42, on: 'allTargets', particles: 'runes', count: 5, shape: 'token', direction: 'up', speed: 0.6, gravity: 2.5, life: 0.6, color: '#D9B3FF', ...st },
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'aoe') },
});

/** Mystic Reversal: attack and health swap — two rune ribbons wind in opposite directions. */
const MYSTIC_REVERSAL = fx({
  id: 'spell.mysticReversal',
  element: 'arcane',
  impactAt: 0.45,
  duration: 1.0,
  layers: [
    ...charge('arcane', { duration: 0.5 }),
    { kind: 'ribbon', at: 0.1, on: 'allTargets', duration: 0.4, turns: 1.6, height: 1.5, radius: 0.95, width: 0.16, ramp: 'arcane', runes: true, ...st },
    { kind: 'ribbon', at: 0.1, on: 'allTargets', duration: 0.4, turns: 1.6, height: 1.5, radius: 0.85, width: 0.16, ramp: 'teal', runes: true, direction: 'down', ...st, minTier: 'medium' },
    { kind: 'flash', at: 0.45, on: 'allTargets', style: 'cross', size: 0.55, duration: 0.14, color: 'highlight', ...st },
    { kind: 'burst', at: 0.45, on: 'allTargets', particles: 'starMotes', count: 8, shape: 'token', direction: 'radial', speed: 2, life: 0.5, orbit: 4, ...st },
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'impact') },
});

const POLYMORPH_WAVE = fx({
  id: 'spell.polymorphWave',
  element: 'arcane',
  impactAt: 0.42,
  duration: 1.0,
  layers: [
    ...charge('arcane', { duration: 0.5 }),
    { kind: 'castCircle', at: 0.05, on: 'boardCenter', duration: 0.7, scale: 3.4, style: 'star', color: 'accent', spin: 1.0 },
    { kind: 'shockwave', at: 0.32, on: 'boardCenter', radius: 8, duration: 0.5, color: 'core', thickness: 0.06 },
    { kind: 'burst', at: 0.42, on: 'allTargets', particles: 'smoke', count: 6, shape: 'token', direction: 'radial', speed: 2, life: 0.6, color: '#EDE6FF', size: 0.45, ...st },
    { kind: 'burst', at: 0.44, on: 'allTargets', particles: 'feathers', count: 5, shape: 'token', direction: 'up', speed: 1.8, life: 1.1, color: '#FFF6DA', ...st },
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'starburst', size: 0.6, duration: 0.14, color: 'highlight', ...st },
  ],
  sound: { start: spellSound('arcane', 'cast'), impact: spellSound('arcane', 'aoe') },
});

/** Spell Reflector: the caster's own spell bounces back as a teal mirror bolt. */
const SPELL_REFLECTOR = fx({
  id: 'spell.spellReflector',
  element: 'arcane',
  impactAt: 0.45,
  duration: 1.0,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.5, scale: 0.9, style: 'hex', color: INK.teal, spin: 1.5 },
    { kind: 'flash', at: 0.08, on: 'source', offset: [0, 0.6, 0], style: 'cross', size: 0.6, duration: 0.14, color: INK.teal },
    { kind: 'projectile', at: 0.12, from: 'source', to: 'allTargets', travel: 0.33, arc: 1.0, curve: -0.6, model: 'orb', trail: 'runes', ease: 'accelerate', scale: 0.85, trailRamp: 'teal', color: INK.teal, ...st },
    ...hit('arcane', { at: 0.45 }),
  ],
  sound: { impact: spellSound('arcane', 'impact') },
});

// ─────────────────────────────────────────────────────────────── holy

/** Holy Strike: a lance of light strikes every target (the enemy minion and the healed hero alike). */
const HOLY_STRIKE = fx({
  id: 'spell.holyStrike',
  element: 'holy',
  impactAt: 0.4,
  duration: 0.95,
  layers: [
    ...charge('holy', { duration: 0.5 }),
    { kind: 'castCircle', at: 0.05, on: 'allTargets', duration: 0.45, scale: 0.75, style: 'holy', color: 'core', spin: 0.8, ...st },
    { kind: 'beam', at: 0.34, from: 'allTargets', offset: [0, 6, 0], to: 'allTargets', duration: 0.28, style: 'holy', width: 0.5, ...st },
    ...only(HARMED, hit('holy', { at: 0.4 })),
    ...only(HELPED, bless({ at: 0.4, ramp: 'heal', particles: 'healCrosses', color: INK.heal, stagger: AREA_STAGGER })),
  ],
  sound: { start: spellSound('holy', 'cast'), impact: spellSound('holy', 'impact') },
});

/** Holy Nova: a golden ring races out from the caster; every character it crosses flares. */
const HOLY_NOVA = fx({
  id: 'spell.holyNova',
  element: 'holy',
  impactAt: 0.45,
  duration: 1.15,
  layers: [
    ...charge('holy', { duration: 0.55, scale: 1.2 }),
    { kind: 'flash', at: 0.3, on: 'source', offset: [0, 0.6, 0], style: 'cross', size: 1.0, duration: 0.2, color: 'core' },
    { kind: 'shockwave', at: 0.3, on: 'source', radius: 9, duration: 0.55, color: 'core', thickness: 0.05 },
    { kind: 'shockwave', at: 0.34, on: 'source', radius: 6, duration: 0.5, color: INK.white, thickness: 0.05, minTier: 'medium' },
    ...only(HARMED, [
      { kind: 'flash', at: 0.45, on: 'allTargets', style: 'cross', size: 0.7, duration: 0.18, color: 'core', ...st },
      { kind: 'burst', at: 0.45, on: 'allTargets', particles: 'starMotes', count: 8, shape: 'token', direction: 'up', speed: 2.2, life: 0.6, color: 'highlight', ...st },
      { kind: 'decal', at: 0.45, on: 'allTargets', decal: 'holyGlyph', size: 0.75, fadeAfter: 0.5, ...st, minTier: 'high' },
    ]),
    ...only(HELPED, [
      { kind: 'flash', at: 0.45, on: 'allTargets', style: 'glow', size: 0.6, duration: 0.2, color: '#DFFFE8', ...st },
      { kind: 'burst', at: 0.45, on: 'allTargets', particles: 'healCrosses', count: 8, shape: 'token', direction: 'up', speed: 1.6, life: 0.8, color: INK.heal, ...st },
    ]),
    { kind: 'burst', at: 0.47, on: 'allTargets', particles: 'feathers', count: 3, shape: 'token', direction: 'up', speed: 1.4, life: 1.0, ...st, minTier: 'medium' },
  ],
  sound: { start: spellSound('holy', 'cast'), impact: spellSound('holy', 'aoe') },
});

function healBig(id: string, el: 'holy' | 'nature', impactAt: number, scale: number): EffectDescriptor {
  const crosses = el === 'nature' ? '#9BFFB8' : INK.heal;
  return fx({
    id,
    element: el,
    impactAt,
    duration: impactAt + 0.75,
    layers: [
      ...charge(el, { duration: impactAt + 0.1, scale: 0.9, motes: false }),
      // Everything stays on the healed token (≤ ~0.65 radius sideways) so neighbours stay readable:
      // a soft ring and a tight helix gather, a light column rises, gold-green motes and crosses float up.
      { kind: 'castCircle', at: 0, on: 'allTargets', duration: impactAt + 0.45, scale: 0.62, style: 'holy', color: crosses, spin: 0.35, ...st },
      { kind: 'ribbon', at: 0.05, on: 'allTargets', duration: impactAt, turns: 2, height: 1.7 * scale, radius: 0.62, width: 0.16, ramp: 'heal', runes: true, ...st },
      { kind: 'burst', at: 0.05, on: 'allTargets', particles: el === 'nature' ? 'leaves' : 'feathers', count: n(6, scale), shape: 'ring', radius: 0.6, direction: 'up', orbit: 3, speed: 0.8, life: 0.9, ...st },
      { kind: 'column', at: impactAt - 0.08, on: 'allTargets', duration: 0.42, height: 2.4 * scale, radius: 0.42, style: 'light', color: '#BFFFD2', ...st },
      { kind: 'flash', at: impactAt, on: 'allTargets', style: 'glow', size: 0.55, duration: 0.16, color: '#DFFFE8', ...st },
      { kind: 'flash', at: impactAt, on: 'allTargets', style: 'cross', size: 0.95, duration: 0.18, color: '#F4FFE0', ...st },
      { kind: 'shockwave', at: impactAt, on: 'allTargets', radius: 0.8, duration: 0.45, thickness: 0.1, color: '#BFFFD2', ...st },
      { kind: 'burst', at: impactAt, on: 'allTargets', particles: 'healCrosses', count: n(12, scale), shape: 'token', direction: 'up', speed: 1.8, life: 1.0, color: crosses, ...st },
      { kind: 'burst', at: impactAt + 0.04, on: 'allTargets', particles: 'glowMotes', count: n(14, scale), shape: 'token', direction: 'up', speed: 1.1, life: 1.1, color: '#FFE58A', colorEnd: '#9BFFB8', emitFor: 0.3, ...st },
      { kind: 'godRays', at: impactAt, on: 'allTargets', duration: 0.6, size: 1.3 * scale, rays: 10, color: '#E9FFD9', ...st, minTier: 'high' },
      { kind: 'light', at: impactAt - 0.1, on: 'allTargets', duration: 0.6, radius: 0.8, intensity: 0.3, color: crosses, ...st, minTier: 'medium' },
    ],
    sound: { start: spellSound(el, 'cast'), impact: spellSound(el, 'impact') },
  });
}

const HEALING_TOUCH = healBig('spell.healingTouch', 'holy', 0.45, 1.1);
const SOUL_GUARDIAN = healBig('spell.soulGuardian', 'holy', 0.45, 1.2);
const SOURCE_HEALING = healBig('spell.sourceHealing', 'nature', 0.42, 1.0);

const DIVINE_FORMATION = fx({
  id: 'spell.divineFormation',
  element: 'holy',
  impactAt: 0.4,
  duration: 0.95,
  layers: [
    ...charge('holy', { duration: 0.5 }),
    gift('holy', { at: 0.1, travel: 0.3 }),
    ...bless({ at: 0.4, ramp: 'shieldGold', particles: 'starMotes', color: INK.goldPale, lite: true }),
  ],
  sound: { start: spellSound('holy', 'cast'), impact: spellSound('holy', 'impact') },
});

// ─────────────────────────────────────────────────────────────── shadow

/**
 * Mind Theft (no aimed target; the board's `card.steal` flies the card between hands): a violet eye
 * sigil opens under the thief, a shadow tendril reaches over the board, a stolen thought — an orb
 * with a skull wisp — is torn out at the centre and reeled back into the caster. Random by design:
 * the fate dice roll at the caster.
 */
const MIND_THEFT = fx({
  id: 'spell.mindTheft',
  element: 'shadow',
  impactAt: 0.62,
  duration: 1.15,
  layers: [
    ...charge('shadow', { duration: 0.5, scale: 1.05 }),
    ...aimSignature({ impactAt: 0.62 }),
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.95, scale: 1.15, style: 'star', color: INK.magenta, spin: -1.1 },
    { kind: 'beam', at: 0.18, from: 'source', offset: [0, 0.5, 0], to: 'boardCenter', duration: 0.26, style: 'shadow', width: 0.34, color: '#B678FF' },
    { kind: 'burst', at: 0.24, on: 'boardCenter', offset: [0, 0.6, 0], particles: 'glowMotes', count: 16, shape: 'ring', radius: 1.2, direction: 'inward', attract: 0.95, orbit: 4, life: 0.26, color: '#D9B3FF', emitFor: 0.12 },
    { kind: 'flash', at: 0.36, on: 'boardCenter', offset: [0, 0.6, 0], style: 'rays', rays: 14, size: 1.3, duration: 0.2, color: '#C08AFF' },
    { kind: 'burst', at: 0.36, on: 'boardCenter', offset: [0, 0.6, 0], particles: 'skulls', count: 1, direction: 'up', speed: 0.6, life: 0.5, size: 0.42 },
    { kind: 'projectile', at: 0.38, from: 'boardCenter', offset: [0, 0.6, 0], to: 'source', travel: 0.24, arc: 1.0, curve: 0.9, model: 'orb', trail: 'ribbon', trailRamp: 'runeMagenta', ease: 'accelerate', scale: 0.85, color: '#D9B3FF' },
    { kind: 'flash', at: 0.62, on: 'source', style: 'starburst', size: 0.9, duration: 0.16, color: '#E9D2FF' },
    { kind: 'burst', at: 0.62, on: 'source', particles: 'glowMotes', count: 14, shape: 'token', direction: 'up', speed: 2, orbit: 3, life: 0.6, color: INK.magenta },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

/**
 * Soul Exchange cast (the swap itself is the director's `hero.swap` that follows): twin soul
 * circles turn against each other under the caster — magenta and gold — and snap with an inked
 * violet ray fan, the cue that two lives are about to trade places.
 */
const SOUL_EXCHANGE = fx({
  id: 'spell.soulExchange',
  element: 'shadow',
  impactAt: 0.4,
  duration: 0.8,
  layers: [
    ...charge('shadow', { duration: 0.42, scale: 1.1 }),
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.7, scale: 1.25, style: 'star', color: INK.magenta, spin: -1.2 },
    { kind: 'castCircle', at: 0.04, on: 'source', duration: 0.66, scale: 0.85, style: 'rune', color: INK.gold, spin: 1.2 },
    { kind: 'ribbon', at: 0.02, on: 'source', duration: 0.38, turns: 2, height: 2.0, radius: 0.9, width: 0.2, ramp: 'runeMagenta', runes: true },
    { kind: 'ribbon', at: 0.04, on: 'source', duration: 0.36, turns: 2, height: 2.0, radius: 0.8, width: 0.18, ramp: 'shieldGold', runes: true, direction: 'down' },
    { kind: 'flash', at: 0.4, on: 'source', style: 'rays', rays: 16, size: 1.5, duration: 0.22, color: '#C08AFF' },
    { kind: 'burst', at: 0.4, on: 'source', particles: 'skulls', count: 2, shape: 'ring', radius: 0.6, direction: 'up', orbit: 4, speed: 1.2, life: 0.7, size: 0.34 },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

const DEATH_TOUCH = fx({
  id: 'spell.deathTouch',
  element: 'shadow',
  impactAt: 0.6,
  duration: 1.15,
  layers: [
    ...charge('shadow', { duration: 0.7, scale: 1.1 }),
    { kind: 'castCircle', at: 0.1, on: 'allTargets', duration: 0.7, scale: 0.8, style: 'star', color: '#8A1E7A', spin: -1.4, ...st },
    { kind: 'burst', at: 0, on: 'source', particles: 'smoke', count: 6, shape: 'ring', radius: 0.9, direction: 'inward', attract: 0.8, color: '#3B1747', size: 0.42, life: 0.4, emitFor: 0.15 },
    bolt('shadow', { at: 0.16, travel: 0.44, scale: 1.3 }),
    ...hit('shadow', { at: 0.6, scale: 1.25 }),
    { kind: 'column', at: 0.6, on: 'allTargets', duration: 0.45, height: 2.6, radius: 0.55, style: 'shadow', ...st, minTier: 'medium' },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

const MIND_CONTROL = fx({
  id: 'spell.mindControl',
  element: 'shadow',
  impactAt: 0.5,
  duration: 1.0,
  layers: [
    ...charge('shadow', { duration: 0.6 }),
    { kind: 'projectile', at: 0.14, from: 'source', to: 'allTargets', travel: 0.36, arc: 1.2, curve: 0.8, spiral: { radius: 0.3, turns: 2 }, model: 'orb', trail: 'runes', ease: 'accelerate', scale: 0.9, trailRamp: 'runeMagenta', color: INK.violet, ...st },
    { kind: 'flash', at: 0.5, on: 'allTargets', style: 'ring', size: 0.85, duration: 0.26, color: INK.magenta, ...st },
    { kind: 'burst', at: 0.5, on: 'allTargets', particles: 'glowMotes', count: 12, shape: 'token', direction: 'up', orbit: 4, speed: 1, life: 0.6, color: INK.violet, ...st },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

const PHANTOM_MIRAGE = fx({
  id: 'spell.phantomMirage',
  element: 'shadow',
  impactAt: 0.4,
  duration: 0.9,
  layers: [
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'smoke', count: 12, shape: 'ring', radius: 1.0, direction: 'up', orbit: 3, speed: 0.6, life: 0.7, color: '#6B4F9E', size: 0.5, emitFor: 0.3, ...st },
    { kind: 'ribbon', at: 0.05, on: 'allTargets', duration: 0.35, turns: 2, height: 1.6, radius: 0.95, width: 0.18, ramp: 'runeMagenta', runes: true, ...st },
    { kind: 'flash', at: 0.4, on: 'allTargets', style: 'ring', size: 0.8, duration: 0.24, color: INK.magenta, ...st },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

/** Sacrifice Pact (and other self-wounds): a blood sigil and a skull bite the own hero. */
const SACRIFICE_PACT = fx({
  id: 'spell.sacrificePact',
  element: 'shadow',
  impactAt: 0.45,
  duration: 0.95,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.6, scale: 0.9, style: 'star', color: INK.blood, spin: -1, ...st },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'glowMotes', count: 12, shape: 'ring', radius: 1.4, direction: 'inward', attract: 0.9, life: 0.35, color: INK.blood, emitFor: 0.2, ...st },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'skulls', count: 1, shape: 'point', direction: 'up', speed: 0.6, life: 0.6, size: 0.5, ...st },
    { kind: 'flash', at: 0.45, on: 'allTargets', style: 'ring', size: 0.85, duration: 0.24, color: INK.blood, ...st },
    { kind: 'burst', at: 0.45, on: 'allTargets', particles: 'smoke', count: 6, shape: 'sphere', radius: 0.7, direction: 'inward', attract: 0.8, color: '#3B0E1E', size: 0.42, life: 0.5, ...st },
  ],
  sound: { start: spellSound('shadow', 'cast'), impact: spellSound('shadow', 'impact') },
});

// ─────────────────────────────────────────────────────────────── nature

/** Soothing Return: a breeze of leaves wraps every target (the bounced minion and the healed hero). */
const SOOTHING_RETURN = fx({
  id: 'spell.soothingReturn',
  element: 'nature',
  impactAt: 0.42,
  duration: 1.0,
  layers: [
    ...charge('nature', { duration: 0.5 }),
    gift('nature', { at: 0.1, travel: 0.32 }),
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'leaves', count: 14, shape: 'ring', radius: 1.0, direction: 'up', orbit: 5, speed: 1.2, life: 0.8, ...st },
    { kind: 'ribbon', at: 0.25, on: 'allTargets', duration: 0.35, turns: 1.8, height: 1.6, radius: 0.95, width: 0.18, ramp: 'nature', runes: false, ...st },
    { kind: 'flash', at: 0.42, on: 'allTargets', style: 'glow', size: 0.65, duration: 0.22, color: 'core', ...st },
    ...only(HELPED, [{ kind: 'burst', at: 0.42, on: 'allTargets', particles: 'healCrosses', count: 10, shape: 'token', direction: 'up', speed: 1.6, life: 0.8, color: INK.heal, ...st }]),
  ],
  sound: { start: spellSound('nature', 'cast'), impact: spellSound('nature', 'impact') },
});

// ─────────────────────────────────────────────────────────────── physical

/** Unity Strike: the whole army hurls golden spears from its row at the enemy hero. */
const UNITY_STRIKE = fx({
  id: 'spell.unityStrike',
  element: 'physical',
  impactAt: 0.5,
  duration: 1.0,
  layers: [
    { kind: 'castCircle', at: 0, on: 'sourceSide', duration: 0.5, scale: 2.4, style: 'hex', color: '#F2C14E', spin: 0.4 },
    { kind: 'burst', at: 0, on: 'sourceSide', particles: 'sparks', count: 14, shape: 'disc', radius: 3.2, direction: 'up', speed: 3, life: 0.3, emitFor: 0.12 },
    bolt('physical', { at: 0.14, from: 'sourceSide', offset: [-2.6, 0.4, 0], travel: 0.36, scale: 1.1, arc: 1.2, curve: 0.3 }),
    bolt('physical', { at: 0.17, from: 'sourceSide', offset: [0, 0.4, 0], travel: 0.33, scale: 1.2, arc: 1.4 }),
    bolt('physical', { at: 0.2, from: 'sourceSide', offset: [2.6, 0.4, 0], travel: 0.3, scale: 1.1, arc: 1.2, curve: -0.3 }),
    ...hit('physical', { at: 0.5, scale: 1.25 }),
    { kind: 'decal', at: 0.5, on: 'allTargets', decal: 'crack', size: 1.1, fadeAfter: 0.7, color: '#E8E2D0', ...st },
  ],
  sound: { start: spellSound('physical', 'cast') },
});

/** Battle Cry: a war shout rings across the own row; every friendly minion flares gold-red. */
const BATTLE_CRY = fx({
  id: 'spell.battleCry',
  element: 'physical',
  impactAt: 0.36,
  duration: 0.95,
  layers: [
    { kind: 'castCircle', at: 0, on: 'targetSide', duration: 0.6, scale: 2.6, style: 'hex', color: '#FF8A4C', spin: 0.6 },
    { kind: 'shockwave', at: 0.2, on: 'targetSide', radius: 5.2, duration: 0.4, color: '#FFB070', thickness: 0.08 },
    { kind: 'ribbon', at: 0.05, on: 'allTargets', duration: 0.32, turns: 1.5, height: 1.6, radius: 0.92, width: 0.2, ramp: 'fire', runes: true, ...st, minTier: 'medium' },
    { kind: 'flash', at: 0.36, on: 'allTargets', style: 'cross', size: 0.6, duration: 0.14, color: '#FFB070', ...st },
    { kind: 'burst', at: 0.36, on: 'allTargets', particles: 'sparks', count: 10, shape: 'token', direction: 'up', speed: 5, spread: 25, gravity: 3, life: 0.45, color: '#FFD08A', ...st },
  ],
  sound: { start: spellSound('physical', 'cast') },
});

const MASS_FORTIFICATION = fx({
  id: 'spell.massFortification',
  element: 'physical',
  impactAt: 0.38,
  duration: 0.95,
  layers: [
    { kind: 'castCircle', at: 0, on: 'targetSide', duration: 0.6, scale: 2.6, style: 'hex', color: '#F2C14E', spin: 0.25 },
    { kind: 'burst', at: 0.1, on: 'allTargets', particles: 'rocks', count: 8, shape: 'ring', radius: 0.95, direction: 'up', speed: 2.6, gravity: 7, size: 0.15, ...st },
    ...bless({ at: 0.38, ramp: 'shieldGold', particles: 'starMotes', color: INK.goldPale, lite: true }),
  ],
  sound: { start: spellSound('physical', 'cast') },
});

/** Shield Breaker: a hammer of light cracks every enemy shield (the pop itself is the keyword effect). */
const SHIELD_BREAKER = fx({
  id: 'spell.shieldBreaker',
  element: 'physical',
  impactAt: 0.4,
  duration: 0.9,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.5, scale: 0.9, style: 'hex', color: '#F2C14E', spin: 0.8 },
    { kind: 'beam', at: 0.32, from: 'allTargets', offset: [0, 5, 0], to: 'allTargets', duration: 0.18, style: 'holy', width: 0.3, ...st },
    { kind: 'flash', at: 0.4, on: 'allTargets', style: 'cross', size: 0.7, duration: 0.14, color: INK.goldPale, ...st },
    { kind: 'burst', at: 0.4, on: 'allTargets', particles: 'sparks', count: 10, direction: 'radial', speed: 6, life: 0.3, color: INK.goldPale, ...st },
  ],
  sound: { start: spellSound('physical', 'cast') },
});

export const effects: EffectDescriptor[] = [
  FIREBALL,
  MIND_THEFT,
  SOUL_EXCHANGE,
  HELLFIRE,
  INFERNO_WAVE,
  EXPLOSIVE_TRAP,
  FROSTBOLT,
  GLACIAL_BURST,
  LIGHTNING_BOLT,
  MAGIC_ARROWS,
  ARCANE_EXPLOSION,
  ARCANE_STORM,
  MASS_DISPEL,
  MYSTIC_REVERSAL,
  POLYMORPH_WAVE,
  SPELL_REFLECTOR,
  HOLY_STRIKE,
  HOLY_NOVA,
  HEALING_TOUCH,
  SOUL_GUARDIAN,
  SOURCE_HEALING,
  DIVINE_FORMATION,
  DEATH_TOUCH,
  MIND_CONTROL,
  PHANTOM_MIRAGE,
  SACRIFICE_PACT,
  SOOTHING_RETURN,
  UNITY_STRIKE,
  BATTLE_CRY,
  MASS_FORTIFICATION,
  SHIELD_BREAKER,
];

