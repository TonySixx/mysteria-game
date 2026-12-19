import { RARITY_COLORS } from '../themes';
import type { EffectDescriptor, ThemeColor } from '../types';
import { deathCore, fx, INK, type Layers } from './kit';

/**
 * Unit lifecycle effects asked for by the director: summon tiers, death, transform, control,
 * bounce, banish and the trigger pulse.
 *
 * Summons play at the director's `landAt` with the unit as target (element = card element).
 * `impactAt` equals the tier's slam (`TIMINGS.summon.<tier>.slamAt`): everything before it is
 * anticipation, the slam is the payoff. The director already adds the slam shake and, for a
 * legendary, the camera focus and slow motion — no accents here. The tiers escalate visibly:
 * common = dust ring; rare = + blue light column and motes; epic = + violet rune ribbon,
 * crystal shards and an upright ring; legendary = gold rune circle, rising gold ribbon,
 * gathering motes, god-rays, light column, double shock ring, confetti of stars and feathers.
 */

const side: ThemeColor = 'side';

function commonLanding(at: number, s = 1): Layers {
  return [
    { kind: 'burst', at, on: 'target', particles: 'dust', count: Math.round(12 * s), shape: 'ring', radius: 0.75 * s, direction: 'radial', speed: 2.6, life: 0.6 },
    { kind: 'burst', at, on: 'target', particles: 'rocks', count: Math.round(4 * s), shape: 'ring', radius: 0.7, direction: 'up', speed: 2.6, size: 0.13 },
    { kind: 'shockwave', at, on: 'target', radius: 1.35 * s, duration: 0.36, color: INK.stone, thickness: 0.16 },
  ];
}

const SUMMON_COMMON: EffectDescriptor = fx({
  id: 'unit.summon',
  element: 'physical',
  impactAt: 0.16,
  duration: 0.6,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.5, scale: 0.85, style: 'rune', color: side, spin: 0.6 },
    ...commonLanding(0.16),
  ],
});

const SUMMON_TOKEN: EffectDescriptor = fx({
  id: 'unit.summon.token',
  element: 'arcane',
  impactAt: 0.12,
  duration: 0.55,
  layers: [
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 10, shape: 'ring', radius: 0.9, direction: 'inward', attract: 0.8, life: 0.25, color: 'highlight' },
    { kind: 'burst', at: 0.12, on: 'target', particles: 'smoke', count: 6, shape: 'ring', radius: 0.5, direction: 'radial', speed: 1.6, life: 0.6, color: '#E8E2F4', size: 0.42 },
    { kind: 'flash', at: 0.12, on: 'target', style: 'starburst', size: 0.6, duration: 0.14, color: 'highlight' },
    { kind: 'burst', at: 0.12, on: 'target', particles: 'starMotes', count: 8, direction: 'radial', speed: 2.4, life: 0.5, color: 'core' },
    { kind: 'shockwave', at: 0.12, on: 'target', radius: 1.0, duration: 0.3, color: 'core', thickness: 0.14, minTier: 'medium' },
  ],
});

const RARE = RARITY_COLORS.rare as ThemeColor;
const EPIC = RARITY_COLORS.epic as ThemeColor;
const GOLD = RARITY_COLORS.legendary as ThemeColor;

const SUMMON_RARE: EffectDescriptor = fx({
  id: 'unit.summon.rare',
  element: 'arcane',
  impactAt: 0.2,
  duration: 0.72,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.62, scale: 0.95, style: 'rune', color: RARE, spin: 0.8 },
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 10, shape: 'ring', radius: 1.1, direction: 'inward', attract: 0.8, life: 0.3, color: '#9CC4FF', emitFor: 0.12 },
    ...commonLanding(0.2),
    { kind: 'column', at: 0.2, on: 'target', duration: 0.42, height: 2.4, radius: 0.5, style: 'light', color: '#8FB8FF' },
    { kind: 'burst', at: 0.2, on: 'target', particles: 'starMotes', count: 12, shape: 'token', direction: 'up', speed: 2.4, life: 0.7, color: '#CFE0FF', colorEnd: RARE },
    { kind: 'burst', at: 0.22, on: 'target', particles: 'glowMotes', count: 6, shape: 'token', direction: 'up', speed: 1.4, life: 0.7, color: 'core', minTier: 'medium' },
  ],
});

const SUMMON_EPIC: EffectDescriptor = fx({
  id: 'unit.summon.epic',
  element: 'arcane',
  impactAt: 0.24,
  duration: 0.85,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.75, scale: 1.05, style: 'star', color: EPIC, spin: 0.9 },
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.34, turns: 2, height: 1.9, radius: 0.95, width: 0.2, ramp: 'arcane', runes: true },
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 12, shape: 'ring', radius: 1.2, direction: 'inward', attract: 0.85, life: 0.32, color: '#D9B3FF', emitFor: 0.14 },
    ...commonLanding(0.24, 1.1),
    { kind: 'flash', at: 0.24, on: 'target', style: 'starburst', size: 0.75, duration: 0.16, color: '#E9D2FF' },
    { kind: 'column', at: 0.24, on: 'target', duration: 0.48, height: 2.8, radius: 0.55, style: 'light', color: '#C08BFF', minTier: 'medium' },
    { kind: 'burst', at: 0.24, on: 'target', particles: 'crystalShards', count: 12, direction: 'radial', speed: 4.4, life: 0.7, color: EPIC },
    { kind: 'burst', at: 0.26, on: 'target', particles: 'starMotes', count: 10, shape: 'token', direction: 'up', speed: 2.6, life: 0.8, color: 'core' },
    { kind: 'shockwave', at: 0.24, on: 'target', radius: 1.1, duration: 0.32, color: EPIC, style: 'upright', thickness: 0.12, minTier: 'medium' },
  ],
});

/** The one that should make a player grin. */
const SUMMON_LEGENDARY: EffectDescriptor = fx({
  id: 'unit.summon.legendary',
  element: 'holy',
  impactAt: 0.42,
  duration: 2.0,
  hold: 1.2,
  layers: [
    // Anticipation: the gold sigil spins up, a rune ribbon climbs, light is sucked in.
    // The wide gold holy circle is medium+ (on low, without bloom, it fills into a yellow disc); low keeps the rune circle.
    { kind: 'castCircle', at: 0, on: 'target', duration: 1.6, scale: 1.45, style: 'holy', color: GOLD, spin: 0.5, minTier: 'medium' },
    { kind: 'castCircle', at: 0.08, on: 'target', duration: 0.9, scale: 0.95, style: 'rune', color: 'core', spin: -1.2 },
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.45, turns: 2.5, height: 2.6, radius: 1.05, width: 0.24, ramp: 'shieldGold', runes: true },
    { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 26, shape: 'ring', radius: 1.8, direction: 'inward', attract: 0.9, life: 0.42, color: INK.goldPale, emitFor: 0.25 },
    { kind: 'burst', at: 0.05, on: 'target', particles: 'glowMotes', count: 10, shape: 'ring', radius: 1.6, direction: 'inward', attract: 0.9, life: 0.38, color: 'core', emitFor: 0.25, minTier: 'medium' },
    // Light pools and god rays are large additive areas: medium+ (low keeps the inked slam, column and rings).
    { kind: 'light', at: 0, on: 'target', duration: 0.5, radius: 1.4, intensity: 0.5, color: GOLD, minTier: 'medium' },
    // Slam.
    { kind: 'flash', at: 0.42, on: 'target', style: 'starburst', size: 1.25, duration: 0.24, color: INK.goldPale },
    // The shared gold stays a quiet frame (~30 %) after the slam: the card's own shapes
    // (`card.<name>.summon`) are the last thing seen.
    { kind: 'godRays', at: 0.42, on: 'target', duration: 0.6, size: 2.4, rays: 12, color: '#FFE7A3', minTier: 'medium' },
    { kind: 'column', at: 0.42, on: 'target', duration: 0.32, height: 3.0, radius: 0.42, style: 'light', color: '#FFE7A3' },
    { kind: 'shockwave', at: 0.42, on: 'target', radius: 2.6, duration: 0.55, color: GOLD, thickness: 0.12 },
    { kind: 'shockwave', at: 0.56, on: 'target', radius: 1.8, duration: 0.45, color: 'core', thickness: 0.1, minTier: 'medium' },
    { kind: 'shockwave', at: 0.44, on: 'target', radius: 1.3, duration: 0.4, color: INK.goldPale, style: 'upright', thickness: 0.1, minTier: 'medium' },
    { kind: 'burst', at: 0.42, on: 'target', particles: 'dust', count: 18, shape: 'ring', radius: 0.8, direction: 'radial', speed: 3.4, life: 0.8 },
    { kind: 'burst', at: 0.42, on: 'target', particles: 'rocks', count: 8, shape: 'ring', radius: 0.8, direction: 'up', speed: 3.6, size: 0.16 },
    // Celebration: a fountain of stars and feathers in gold and the card's element colour.
    { kind: 'burst', at: 0.44, on: 'target', particles: 'starMotes', count: 16, shape: 'token', direction: 'up', speed: 4.6, spread: 38, gravity: 3.2, drag: 1.4, life: 1.0, color: INK.goldPale, colorEnd: GOLD },
    { kind: 'burst', at: 0.48, on: 'target', particles: 'starMotes', count: 16, shape: 'token', direction: 'up', speed: 4.2, spread: 44, gravity: 3.2, drag: 1.4, life: 1.2, color: 'core', minTier: 'medium' },
    { kind: 'burst', at: 0.5, on: 'target', particles: 'feathers', count: 10, shape: 'token', direction: 'up', speed: 2.4, life: 1.5, color: '#FFF6DA', minTier: 'medium' },
    { kind: 'burst', at: 0.42, on: 'target', particles: 'crystalShards', count: 14, direction: 'radial', speed: 5, life: 0.8, color: GOLD },
    { kind: 'decal', at: 0.42, on: 'target', decal: 'holyGlyph', size: 1.5, fadeAfter: 1.1, color: GOLD, minTier: 'medium' },
    { kind: 'light', at: 0.42, on: 'target', duration: 0.5, radius: 1.5, intensity: 0.45, color: GOLD, minTier: 'medium' },
    // Settle: a ring of gold sparks orbits once and lifts away.
    { kind: 'burst', at: 0.7, on: 'target', particles: 'glowMotes', count: 8, shape: 'ring', radius: 1.15, direction: 'up', speed: 0.6, orbit: 3.2, gravity: -1.4, life: 0.8, color: INK.goldPale },
  ],
});

/**
 * Death (with `unit.die`: the board cracks the ghost token for `crackFor` = 0.3 s and the runtime
 * bursts it into stone chips and violet crystals). This effect is the anticipation and the
 * accents around that burst: glowing cracks, violet energy sucked into the token, then an inked
 * violet star, extra chips, a soul wisp rising and a dim violet light pool. No `shatter` layer
 * (the runtime's own `unit.die` burst is the payoff; avoids a double burst).
 * `allTargets` so the scaffold's one-call-for-all-deaths shape works too.
 */
const DEATH: EffectDescriptor = fx({ id: 'unit.death', element: 'arcane', impactAt: 0.3, duration: 1.0, layers: deathCore() });

const TRANSFORM: EffectDescriptor = fx({
  id: 'unit.transform',
  element: 'arcane',
  impactAt: 0.3,
  duration: 0.85,
  layers: [
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.34, turns: 2.4, height: 1.6, radius: 0.9, width: 0.2, ramp: 'arcane', runes: true },
    { kind: 'burst', at: 0, on: 'target', particles: 'runes', count: 6, shape: 'ring', radius: 0.9, direction: 'up', orbit: 6, speed: 0.8, life: 0.4 },
    { kind: 'burst', at: 0.28, on: 'target', particles: 'smoke', count: 9, shape: 'token', direction: 'radial', speed: 2.2, life: 0.7, color: '#EDE6FF', colorEnd: '#B9A6E8', size: 0.5 },
    { kind: 'flash', at: 0.3, on: 'target', style: 'starburst', size: 0.75, duration: 0.15, color: 'highlight' },
    { kind: 'burst', at: 0.3, on: 'target', particles: 'starMotes', count: 12, direction: 'radial', speed: 3.2, life: 0.6, color: 'core' },
    { kind: 'shockwave', at: 0.3, on: 'target', radius: 1.1, duration: 0.3, color: 'core', thickness: 0.14, minTier: 'medium' },
  ],
});

/** Mind control / temporary control: a violet tether of runes coils the unit and it lands under its new owner's sigil. */
const CONTROL: EffectDescriptor = fx({
  id: 'unit.control',
  element: 'shadow',
  impactAt: 0.75,
  duration: 1.0,
  layers: [
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.55, turns: 3, height: 1.8, radius: 0.85, width: 0.2, ramp: 'runeMagenta', runes: true, direction: 'down' },
    { kind: 'burst', at: 0.05, on: 'target', particles: 'glowMotes', count: 16, shape: 'ring', radius: 0.95, direction: 'up', orbit: 4.5, speed: 0.5, life: 0.7, color: INK.violet, emitFor: 0.3 },
    { kind: 'burst', at: 0.1, on: 'target', particles: 'smoke', count: 5, shape: 'ring', radius: 0.7, direction: 'up', orbit: 3, speed: 0.6, life: 0.7, color: '#3B1747', size: 0.4 },
    { kind: 'castCircle', at: 0.55, on: 'target', duration: 0.45, scale: 0.85, style: 'star', color: side, spin: 1.2 },
    { kind: 'flash', at: 0.75, on: 'target', style: 'ring', size: 0.8, duration: 0.24, color: side },
    { kind: 'burst', at: 0.75, on: 'target', particles: 'starMotes', count: 10, direction: 'radial', speed: 2.6, life: 0.5, color: side },
  ],
});

/** Bounce to hand: lift, a whirl of motes and a puff; the board flies the card. */
const BOUNCE: EffectDescriptor = fx({
  id: 'unit.bounce',
  element: 'nature',
  impactAt: 0.15,
  duration: 0.85,
  layers: [
    { kind: 'burst', at: 0, on: 'target', particles: 'dust', count: 8, shape: 'ring', radius: 0.6, direction: 'radial', speed: 1.8, life: 0.5 },
    { kind: 'ribbon', at: 0, on: 'target', duration: 0.4, turns: 1.6, height: 1.8, radius: 0.8, width: 0.16, ramp: 'teal', runes: false },
    { kind: 'flash', at: 0.15, on: 'target', style: 'glow', size: 0.6, duration: 0.2, color: 'highlight' },
    { kind: 'burst', at: 0.15, on: 'target', particles: 'glowMotes', count: 12, shape: 'token', direction: 'up', speed: 2.8, gravity: -2, life: 0.6, color: 'core' },
    { kind: 'burst', at: 0.15, on: 'target', particles: 'leaves', count: 6, shape: 'token', direction: 'up', speed: 2.2, life: 0.8, orbit: 3, minTier: 'medium' },
  ],
});

/** Removed from the game (not a death): the unit fades into a dark rune and dissolving smoke. */
const BANISH: EffectDescriptor = fx({
  id: 'unit.banish',
  element: 'shadow',
  impactAt: 0.3,
  duration: 0.9,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.7, scale: 0.85, style: 'star', color: '#8A1E7A', spin: -0.8, stagger: 0.06 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'smoke', count: 8, shape: 'token', direction: 'up', speed: 0.8, life: 0.8, color: '#3B1747', size: 0.45, emitFor: 0.3, stagger: 0.06 },
    { kind: 'column', at: 0.1, on: 'allTargets', duration: 0.45, height: 2.0, radius: 0.45, style: 'shadow', stagger: 0.06, minTier: 'medium' },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'ring', size: 0.7, duration: 0.22, color: INK.violet, stagger: 0.06 },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'glowMotes', count: 8, shape: 'token', direction: 'up', speed: 2, gravity: -2, life: 0.6, color: INK.violet, stagger: 0.06 },
  ],
});

/**
 * A unit's ability fires (battlecry, deathrattle, end of turn, spell reaction): a short rune
 * pulse in the element colour. Fires often (several per turn end), so it stays small and quiet.
 */
const TRIGGER: EffectDescriptor = fx({
  id: 'trigger.pulse',
  element: 'arcane',
  impactAt: 0.12,
  duration: 0.45,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.38, scale: 0.75, style: 'rune', color: 'core', spin: 1.4 },
    { kind: 'flash', at: 0.12, on: 'target', style: 'ring', size: 0.62, duration: 0.2, color: 'highlight' },
    { kind: 'burst', at: 0.12, on: 'target', particles: 'glowMotes', count: 6, shape: 'token', direction: 'up', speed: 1.6, life: 0.45, color: 'core' },
  ],
});

export const effects: EffectDescriptor[] = [SUMMON_COMMON, SUMMON_TOKEN, SUMMON_RARE, SUMMON_EPIC, SUMMON_LEGENDARY, DEATH, TRANSFORM, CONTROL, BOUNCE, BANISH, TRIGGER];
