import type { EffectDescriptor } from '../types';
import { fx, hit, INK } from './kit';

/**
 * Match-level moments: secret reveal, hero health swap, hero defeat, fatigue, card burn.
 * Targets are heroes (`hero:<side>` anchors always resolve, with layout fallbacks).
 */

/**
 * Secret reveal (director: at 0 on the owner's hero, element = the secret's element, commit at
 * 0.3, the triggered effect follows at 0.9; the director adds the camera focus and slow motion).
 */
const SECRET_REVEAL: EffectDescriptor = fx({
  id: 'secret.reveal',
  element: 'arcane',
  impactAt: 0.3,
  duration: 1.1,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.95, scale: 1.0, style: 'star', color: INK.magenta, spin: 1.6 },
    { kind: 'burst', at: 0, on: 'target', particles: 'runes', count: 10, shape: 'ring', radius: 1.6, direction: 'inward', attract: 0.85, life: 0.32, color: '#FF9BEA', emitFor: 0.15 },
    { kind: 'flash', at: 0.3, on: 'target', offset: [0, 0.6, 0], style: 'starburst', size: 1.05, duration: 0.2, color: '#FFD6F6' },
    { kind: 'burst', at: 0.3, on: 'target', offset: [0, 0.6, 0], particles: 'starMotes', count: 18, direction: 'radial', speed: 3.6, life: 0.7, color: 'core' },
    { kind: 'burst', at: 0.3, on: 'target', offset: [0, 0.6, 0], particles: 'runes', count: 6, direction: 'up', speed: 2, life: 0.8, color: INK.magenta },
    { kind: 'shockwave', at: 0.3, on: 'target', radius: 2.0, duration: 0.42, color: INK.magenta, thickness: 0.12 },
    { kind: 'shockwave', at: 0.32, on: 'target', offset: [0, 0.6, 0], radius: 1.1, duration: 0.3, color: 'core', style: 'upright', thickness: 0.1, minTier: 'medium' },
  ],
});

/**
 * Soul Exchange: each hero's soul rises, both souls meet over the board centre and swap; at
 * `swapAt` (0.75) each medallion is struck by the other's soul.
 */
const HERO_SWAP: EffectDescriptor = fx({
  id: 'hero.swap',
  element: 'shadow',
  impactAt: 0.75,
  duration: 1.4,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 1.2, scale: 1.0, style: 'star', color: INK.magenta, spin: -0.8 },
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 0.4, turns: 2, height: 2.0, radius: 1.2, width: 0.22, ramp: 'runeMagenta', runes: true },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'glowMotes', count: 14, shape: 'token', direction: 'up', speed: 1.6, orbit: 3, life: 0.5, color: INK.violet, emitFor: 0.2 },
    // Each hero's soul is torn out and flies to the centre (per-source stream), they whirl, then fly back crossed.
    { kind: 'projectile', at: 0.1, from: 'allTargets', offset: [0, 0.3, 0], to: 'boardCenter', travel: 0.36, arc: 1.6, curve: 0.9, model: 'orb', trail: 'ribbon', ease: 'decelerate', scale: 0.7, color: INK.violet, trailRamp: 'runeMagenta' },
    { kind: 'burst', at: 0.36, on: 'boardCenter', offset: [0, 0.6, 0], particles: 'glowMotes', count: 18, shape: 'ring', radius: 1.4, direction: 'inward', attract: 0.95, orbit: 5, life: 0.3, color: INK.violet, emitFor: 0.14 },
    { kind: 'burst', at: 0.38, on: 'boardCenter', offset: [0, 0.6, 0], particles: 'skulls', count: 2, shape: 'sphere', radius: 0.3, direction: 'random', speed: 0.6, life: 0.4, size: 0.4 },
    { kind: 'flash', at: 0.5, on: 'boardCenter', offset: [0, 0.6, 0], style: 'ring', size: 1.0, duration: 0.2, color: INK.magenta },
    { kind: 'projectile', at: 0.52, from: 'boardCenter', offset: [0, 0.6, 0], to: 'allTargets', travel: 0.23, arc: 0.8, curve: -1.2, model: 'orb', trail: 'ribbon', ease: 'accelerate', scale: 0.8, color: INK.violet, trailRamp: 'runeMagenta' },
    ...hit('shadow', { at: 0.75, stagger: 0, scale: 1.15 }),
    { kind: 'burst', at: 0.75, on: 'allTargets', particles: 'starMotes', count: 12, direction: 'radial', speed: 3, life: 0.6, color: '#FF9BEA' },
  ],
});

/** A hero falls: cracks race across the medallion, light is sucked in, then it bursts (big moment). */
const HERO_DEFEAT: EffectDescriptor = fx({
  id: 'hero.defeat',
  element: 'shadow',
  impactAt: 0.9,
  duration: 1.6,
  hold: 1.4,
  layers: [
    { kind: 'decal', at: 0, on: 'target', decal: 'crack', size: 1.8, fadeAfter: 1.4, color: INK.violet },
    { kind: 'light', at: 0, on: 'target', duration: 1.2, radius: 2.0, intensity: 0.6, color: '#9A5BFF' },
    { kind: 'burst', at: 0.1, on: 'target', particles: 'glowMotes', count: 30, shape: 'ring', radius: 2.2, direction: 'inward', attract: 0.95, life: 0.5, color: INK.violet, emitFor: 0.6 },
    { kind: 'burst', at: 0.2, on: 'target', particles: 'lightningSparks', count: 10, shape: 'token', radius: 1, direction: 'random', life: 0.25, color: '#D9B3FF', emitFor: 0.6 },
    { kind: 'ribbon', at: 0.3, on: 'target', duration: 0.6, turns: 2.5, height: 2.2, radius: 1.3, width: 0.22, ramp: 'runeMagenta', runes: true, direction: 'down' },
    { kind: 'flash', at: 0.9, on: 'target', style: 'starburst', size: 1.6, duration: 0.28, color: '#E9D2FF' },
    { kind: 'burst', at: 0.9, on: 'target', particles: 'rocks', count: 34, shape: 'token', radius: 1.0, direction: 'radial', speed: 6, size: 0.24 },
    { kind: 'burst', at: 0.9, on: 'target', particles: 'crystalShards', count: 22, shape: 'token', radius: 1.0, direction: 'radial', speed: 5.4, color: INK.violet },
    { kind: 'burst', at: 0.9, on: 'target', particles: 'glowMotes', count: 20, shape: 'token', direction: 'up', speed: 2.4, gravity: -1.5, life: 1.2, color: INK.violet },
    { kind: 'shockwave', at: 0.9, on: 'target', radius: 3.4, duration: 0.6, color: INK.violet, thickness: 0.12 },
    { kind: 'shockwave', at: 0.94, on: 'target', radius: 1.8, duration: 0.4, color: '#E9D2FF', style: 'upright', thickness: 0.1, minTier: 'medium' },
    { kind: 'column', at: 0.9, on: 'target', duration: 0.7, height: 5, radius: 0.9, style: 'shadow' },
  ],
});

/**
 * Fatigue: a skull leaves the empty deck (to the right of the hero), dusty, and bites the hero at
 * 0.62 (director `fatigue.impactAt`).
 */
const FATIGUE: EffectDescriptor = fx({
  id: 'deck.fatigue',
  element: 'shadow',
  impactAt: 0.62,
  duration: 1.15,
  layers: [
    { kind: 'burst', at: 0, on: 'target', offset: [5.2, 0.2, 0], particles: 'dust', count: 14, shape: 'sphere', radius: 0.6, direction: 'radial', speed: 1.8, life: 0.8 },
    { kind: 'burst', at: 0.05, on: 'target', offset: [5.2, 0.2, 0], particles: 'smoke', count: 6, shape: 'sphere', radius: 0.4, direction: 'up', speed: 0.8, life: 0.8, color: '#4A3F6B', size: 0.42 },
    { kind: 'projectile', at: 0.18, from: 'target', offset: [5.2, 0.5, 0], to: 'target', travel: 0.44, arc: 1.2, curve: 0.6, model: 'skull', trail: 'smoke', ease: 'accelerate', scale: 1.15 },
    ...hit('shadow', { on: 'target', at: 0.62, scale: 1.1 }),
  ],
});

/** A drawn card that does not fit burns (director `card.burn`, 1.25 s). */
const CARD_BURN: EffectDescriptor = fx({
  id: 'card.burn',
  element: 'fire',
  impactAt: 0.4,
  duration: 1.2,
  layers: [
    { kind: 'burst', at: 0, on: 'target', particles: 'embers', count: 12, shape: 'sphere', radius: 0.5, direction: 'up', speed: 1.4, life: 0.7, emitFor: 0.35 },
    { kind: 'burst', at: 0.15, on: 'target', particles: 'flames', count: 14, shape: 'sphere', radius: 0.45, direction: 'up', speed: 1.4, life: 0.5, emitFor: 0.4 },
    { kind: 'flash', at: 0.4, on: 'target', style: 'starburst', size: 0.65, duration: 0.16, color: 'accent' },
    { kind: 'burst', at: 0.45, on: 'target', particles: 'smoke', count: 8, shape: 'sphere', radius: 0.4, direction: 'up', speed: 1, life: 0.9, color: '#3A2A3A', size: 0.42, emitFor: 0.3 },
    { kind: 'burst', at: 0.5, on: 'target', particles: 'embers', count: 16, shape: 'sphere', radius: 0.5, direction: 'up', speed: 1.8, gravity: -1.5, life: 0.9, color: '#FFB070' },
  ],
});

export const effects: EffectDescriptor[] = [SECRET_REVEAL, HERO_SWAP, HERO_DEFEAT, FATIGUE, CARD_BURN];
