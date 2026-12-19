import type { EffectDescriptor } from '../types';
import { fx, INK } from './kit';

/**
 * Keyword and state changes (director `KEYWORD_EFFECTS`, plus silence / stealth for cards).
 * The board keeps the persistent look (bubble, ice shell, shield wall) from the unit state; these
 * effects are the transitions. Keyword fx start "early" (commit − impactAt) with no element, so
 * each descriptor carries its own element and literal colours.
 */

const FREEZE: EffectDescriptor = fx({
  id: 'keyword.freeze',
  element: 'frost',
  impactAt: 0.25,
  duration: 1.0,
  layers: [
    // Ice grows over the token: frost creeps out on the stone, crystals converge and set...
    { kind: 'decal', at: 0, on: 'allTargets', decal: 'frost', fadeAfter: 1.2, size: 1.15, stagger: 0.045 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'snow', count: 18, shape: 'ring', radius: 1.0, direction: 'inward', attract: 0.7, orbit: 2.4, life: 0.4, emitFor: 0.12, stagger: 0.045 },
    { kind: 'burst', at: 0.02, on: 'allTargets', particles: 'iceShards', count: 10, shape: 'ring', radius: 0.85, direction: 'inward', attract: 0.9, speed: 2.6, life: 0.24, size: 0.22, color: '#CFF6FF', emitFor: 0.16, stagger: 0.045 },
    { kind: 'overlay', at: 0.22, on: 'allTargets', overlay: 'frostShell', action: 'gain', stagger: 0.045 },
    // ...then the crack-snap: an inked white-blue snap, a crisp cross, a hairline ring and a crack...
    { kind: 'flash', at: 0.25, on: 'allTargets', style: 'starburst', size: 0.8, duration: 0.09, color: '#E8FDFF', stagger: 0.045 },
    { kind: 'flash', at: 0.25, on: 'allTargets', style: 'cross', size: 0.95, duration: 0.14, color: INK.white, stagger: 0.045 },
    { kind: 'shockwave', at: 0.25, on: 'allTargets', radius: 0.9, duration: 0.24, thickness: 0.08, color: '#BFF3FF', stagger: 0.045 },
    { kind: 'decal', at: 0.25, on: 'allTargets', decal: 'crack', size: 0.85, fadeAfter: 0.55, color: '#CFF6FF', stagger: 0.045, minTier: 'medium' },
    { kind: 'burst', at: 0.25, on: 'allTargets', particles: 'iceShards', count: 8, shape: 'token', direction: 'up', speed: 2.2, life: 0.5, size: 0.24, stagger: 0.045 },
    // ...and frost breath rolls off along the stone.
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'smoke', count: 5, shape: 'ring', radius: 0.55, direction: 'radial', speed: 0.9, life: 0.8, size: 0.38, color: '#E6F7FF', colorEnd: '#9FC8E8', stagger: 0.045, minTier: 'medium' },
    { kind: 'light', at: 0.2, on: 'allTargets', duration: 0.5, radius: 1.0, intensity: 0.45, color: '#8FE3FF', stagger: 0.045, minTier: 'high' },
  ],
});

const THAW: EffectDescriptor = fx({
  id: 'keyword.thaw',
  element: 'frost',
  impactAt: 0.15,
  duration: 0.7,
  layers: [
    { kind: 'overlay', at: 0.1, on: 'allTargets', overlay: 'frostShell', action: 'pop', stagger: 0.05 },
    { kind: 'burst', at: 0.15, on: 'allTargets', particles: 'iceShards', count: 6, shape: 'token', direction: 'radial', speed: 2.2, gravity: 9, life: 0.5, size: 0.2, stagger: 0.05 },
    { kind: 'burst', at: 0.15, on: 'allTargets', particles: 'glowMotes', count: 8, shape: 'token', direction: 'up', speed: 0.6, gravity: 2.5, life: 0.5, color: '#BFF3FF', stagger: 0.05 },
    { kind: 'burst', at: 0.2, on: 'allTargets', particles: 'smoke', count: 4, shape: 'token', direction: 'up', speed: 0.8, life: 0.7, color: '#E6F7FF', size: 0.35, stagger: 0.05, minTier: 'medium' },
  ],
});

/**
 * The one and only shield pop (the board's `unit.shieldPop` no longer plays one). Three beats:
 * the blow lands and the golden dome flares with white crack lines (3 frames), the dome bursts
 * (inked white-gold star, big faceted gold shards thrown off its surface, the runtime's hex
 * shards), then a thin gold ring and falling glints settle. Shape over coverage: the token, its
 * gems and the number underneath stay readable after the first 0.1 s.
 */
const SHIELD_POP: EffectDescriptor = fx({
  id: 'keyword.divineShield.pop',
  element: 'holy',
  impactAt: 0.05,
  duration: 0.75,
  layers: [
    // Crack: the dome silhouette flares and white fracture lines run over it.
    { kind: 'shockwave', at: 0, on: 'allTargets', style: 'dome', radius: 0.8, thickness: 0.14, duration: 0.1, color: '#FFF4D0', stagger: 0.045 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'lightningSparks', count: 7, shape: 'sphere', radius: 0.72, direction: 'random', speed: 0.4, life: 0.1, color: INK.white, colorEnd: INK.goldPale, stagger: 0.045 },
    // Burst: the dome breaks (the runtime overlay pop adds its ring and 34 small hex shards).
    { kind: 'overlay', at: 0.05, on: 'allTargets', overlay: 'divineShield', action: 'pop', stagger: 0.045 },
    // Inked gold ray fan + a small pale snap: reads at a glance next to the number without a glow wash.
    { kind: 'flash', at: 0.05, on: 'allTargets', style: 'rays', rays: 14, size: 1.35, duration: 0.2, color: '#FFE58A', stagger: 0.045 },
    { kind: 'flash', at: 0.05, on: 'allTargets', style: 'starburst', size: 0.62, duration: 0.08, color: '#FFF4D0', stagger: 0.045 },
    // Hex-lattice plates of the dome fly outward 1–2 token widths and tumble down.
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'hexShards', count: 14, shape: 'sphere', radius: 0.75, direction: 'radial', speed: 6.5, gravity: 7, drag: 1.0, life: 0.7, size: 0.3, color: '#FFE58A', colorEnd: INK.gold, stagger: 0.045 },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'crystalShards', count: 6, shape: 'sphere', radius: 0.7, direction: 'radial', speed: 5, gravity: 9, drag: 1.2, life: 0.6, size: 0.24, color: INK.gold, colorEnd: '#C98A1E', stagger: 0.045, minTier: 'medium' },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'sparks', count: 10, shape: 'sphere', radius: 0.6, direction: 'radial', speed: 8, life: 0.22, color: INK.white, colorEnd: INK.gold, stagger: 0.045, minTier: 'medium' },
    // Settle: an upright gold ring opens, glints drift down.
    { kind: 'shockwave', at: 0.05, on: 'allTargets', radius: 1.15, thickness: 0.07, duration: 0.24, color: '#FFF4D0', stagger: 0.045 },
    { kind: 'shockwave', at: 0.07, on: 'allTargets', style: 'upright', radius: 1.25, thickness: 0.08, duration: 0.3, color: INK.gold, stagger: 0.045, minTier: 'medium' },
    { kind: 'burst', at: 0.12, on: 'allTargets', particles: 'starMotes', count: 8, shape: 'sphere', radius: 0.8, direction: 'up', speed: 0.5, gravity: 1.6, life: 0.55, color: INK.goldPale, stagger: 0.045, minTier: 'medium' },
    { kind: 'light', at: 0.05, on: 'allTargets', duration: 0.22, radius: 0.9, intensity: 0.35, color: '#FFD66B', stagger: 0.045, minTier: 'high' },
  ],
});

const SHIELD_GAIN: EffectDescriptor = fx({
  id: 'keyword.divineShield.gain',
  element: 'holy',
  impactAt: 0.3,
  duration: 0.75,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.55, scale: 0.75, style: 'holy', color: INK.gold, spin: 0.6, stagger: 0.045 },
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 0.34, turns: 1.8, height: 1.5, radius: 0.95, width: 0.18, ramp: 'shieldGold', runes: true, stagger: 0.045 },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'glowMotes', count: 10, shape: 'sphere', radius: 1.0, direction: 'inward', attract: 0.9, life: 0.32, color: INK.goldPale, emitFor: 0.12, stagger: 0.045 },
    { kind: 'overlay', at: 0.3, on: 'allTargets', overlay: 'divineShield', action: 'gain', stagger: 0.045 },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'glow', size: 0.7, duration: 0.22, color: INK.goldPale, stagger: 0.045 },
  ],
});

const TAUNT_GAIN: EffectDescriptor = fx({
  id: 'keyword.taunt.gain',
  element: 'physical',
  impactAt: 0.25,
  duration: 0.7,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.55, scale: 0.9, style: 'hex', color: '#F2C14E', spin: 0.2, stagger: 0.045 },
    { kind: 'burst', at: 0.08, on: 'allTargets', particles: 'rocks', count: 8, shape: 'ring', radius: 0.95, direction: 'up', speed: 2.4, gravity: 6, size: 0.15, stagger: 0.045 },
    { kind: 'overlay', at: 0.25, on: 'allTargets', overlay: 'taunt', action: 'gain', stagger: 0.045 },
    { kind: 'shockwave', at: 0.25, on: 'allTargets', radius: 1.2, duration: 0.3, color: '#F2C14E', thickness: 0.14, stagger: 0.045 },
    { kind: 'burst', at: 0.25, on: 'allTargets', particles: 'dust', count: 8, shape: 'ring', radius: 0.9, direction: 'up', speed: 1.4, life: 0.5, stagger: 0.045, minTier: 'medium' },
  ],
});

const TAUNT_LOSE: EffectDescriptor = fx({
  id: 'keyword.taunt.lose',
  element: 'physical',
  impactAt: 0.2,
  duration: 0.65,
  layers: [
    { kind: 'overlay', at: 0.15, on: 'allTargets', overlay: 'taunt', action: 'pop', stagger: 0.045 },
    { kind: 'burst', at: 0.2, on: 'allTargets', particles: 'rocks', count: 9, shape: 'ring', radius: 0.95, direction: 'radial', speed: 1.8, gravity: 10, size: 0.16, stagger: 0.045 },
    { kind: 'burst', at: 0.22, on: 'allTargets', particles: 'dust', count: 8, shape: 'ring', radius: 0.95, direction: 'radial', speed: 1.4, life: 0.6, stagger: 0.045 },
    { kind: 'decal', at: 0.2, on: 'allTargets', decal: 'crack', size: 0.9, fadeAfter: 0.5, color: '#9AA3C7', stagger: 0.045, minTier: 'medium' },
  ],
});

/** Silence (Silence Assassin, Mass Dispel flavour): a violet hush ring and a falling glyph. */
const SILENCE: EffectDescriptor = fx({
  id: 'keyword.silence',
  element: 'arcane',
  impactAt: 0.2,
  duration: 0.65,
  layers: [
    { kind: 'overlay', at: 0.2, on: 'allTargets', overlay: 'silence', action: 'gain', stagger: 0.045 },
    { kind: 'flash', at: 0.2, on: 'allTargets', style: 'ring', size: 0.75, duration: 0.24, color: INK.violet, stagger: 0.045 },
    { kind: 'burst', at: 0.2, on: 'allTargets', particles: 'runes', count: 5, shape: 'token', direction: 'up', speed: 0.6, gravity: 2.5, life: 0.6, color: '#D9B3FF', stagger: 0.045 },
  ],
  // Silence has no semantic cue of its own (audio README: a descriptor may name `unit.silence`).
  sound: { start: 'unit.silence' },
});

/** Stealth gain: smoke curls around the unit. */
const STEALTH: EffectDescriptor = fx({
  id: 'keyword.stealth.gain',
  element: 'shadow',
  impactAt: 0.25,
  duration: 0.7,
  layers: [
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'smoke', count: 10, shape: 'ring', radius: 0.9, direction: 'up', orbit: 3, speed: 0.7, life: 0.7, color: '#4A3F6B', size: 0.45, emitFor: 0.2, stagger: 0.045 },
    { kind: 'overlay', at: 0.25, on: 'allTargets', overlay: 'stealth', action: 'gain', stagger: 0.045 },
  ],
});

export const effects: EffectDescriptor[] = [FREEZE, THAW, SHIELD_POP, SHIELD_GAIN, TAUNT_GAIN, TAUNT_LOSE, SILENCE, STEALTH];
