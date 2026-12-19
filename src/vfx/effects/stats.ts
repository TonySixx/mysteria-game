import type { EffectDescriptor } from '../types';
import { fx, INK } from './kit';

/**
 * Stat and resource changes: buff / debuff (cause element), healing (holy), mana gain and overload
 * (arcane, at the owner's hero — the mana bar itself is DOM HUD).
 */

const BUFF: EffectDescriptor = fx({
  id: 'stat.buff',
  element: 'physical',
  impactAt: 0.3,
  duration: 0.75,
  layers: [
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 0.38, turns: 1.6, height: 1.6, radius: 0.92, width: 0.2, ramp: 'shieldGold', runes: true, stagger: 0.045 },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'glowMotes', count: 10, shape: 'ring', radius: 0.9, direction: 'up', speed: 2.2, gravity: -2, life: 0.55, color: INK.goldPale, stagger: 0.045 },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'cross', size: 0.55, duration: 0.14, color: INK.gold, stagger: 0.045 },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'sparks', count: 8, shape: 'token', direction: 'up', speed: 4.5, spread: 25, gravity: 2, life: 0.4, color: 'core', stagger: 0.045, minTier: 'medium' },
  ],
});

const DEBUFF: EffectDescriptor = fx({
  id: 'stat.debuff',
  element: 'shadow',
  impactAt: 0.3,
  duration: 0.75,
  layers: [
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 0.4, turns: 1.4, height: 1.6, radius: 0.9, width: 0.18, ramp: 'poison', runes: true, direction: 'down', stagger: 0.045 },
    { kind: 'burst', at: 0.05, on: 'allTargets', particles: 'smoke', count: 6, shape: 'token', direction: 'up', speed: 0.3, gravity: 1.6, life: 0.6, color: '#3B1747', size: 0.36, stagger: 0.045 },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'ring', size: 0.6, duration: 0.2, color: '#9A5BFF', stagger: 0.045 },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'glowMotes', count: 8, shape: 'token', direction: 'up', speed: 0.4, gravity: 3.5, life: 0.55, color: 'highlight', stagger: 0.045 },
  ],
});

const HEAL: EffectDescriptor = fx({
  id: 'heal.generic',
  element: 'holy',
  impactAt: 0.3,
  duration: 0.85,
  layers: [
    { kind: 'castCircle', at: 0, on: 'allTargets', duration: 0.6, scale: 0.7, style: 'holy', color: INK.heal, spin: 0.4, stagger: 0.045, minTier: 'medium' },
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 0.38, turns: 1.5, height: 1.5, radius: 0.9, width: 0.18, ramp: 'heal', runes: false, stagger: 0.045 },
    { kind: 'column', at: 0.22, on: 'allTargets', duration: 0.4, height: 1.8, radius: 0.42, style: 'light', color: '#CFFFE0', stagger: 0.045, minTier: 'medium' },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'healCrosses', count: 10, shape: 'token', direction: 'up', speed: 1.4, life: 0.9, color: INK.heal, stagger: 0.045 },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'glow', size: 0.6, duration: 0.22, color: '#CFFFE0', stagger: 0.045 },
  ],
});

const MANA_GAIN: EffectDescriptor = fx({
  id: 'mana.gain',
  element: 'arcane',
  impactAt: 0.05,
  duration: 0.6,
  layers: [
    { kind: 'flash', at: 0.05, on: 'target', offset: [0, 0.4, 0], style: 'cross', size: 0.55, duration: 0.14, color: INK.mana },
    { kind: 'burst', at: 0.05, on: 'target', particles: 'crystalShards', count: 8, shape: 'token', direction: 'up', speed: 3.2, gravity: 4, life: 0.6, color: INK.mana },
    { kind: 'burst', at: 0.05, on: 'target', particles: 'starMotes', count: 8, shape: 'token', direction: 'up', speed: 1.8, life: 0.6, color: '#BDEBFF', minTier: 'medium' },
  ],
});

const MANA_OVERLOAD: EffectDescriptor = fx({
  id: 'mana.overload',
  element: 'arcane',
  impactAt: 0.05,
  duration: 0.7,
  layers: [
    { kind: 'castCircle', at: 0, on: 'target', duration: 0.6, scale: 0.8, style: 'hex', color: INK.magenta, spin: -0.6 },
    { kind: 'flash', at: 0.05, on: 'target', offset: [0, 0.4, 0], style: 'ring', size: 0.6, duration: 0.22, color: INK.magenta },
    { kind: 'burst', at: 0.05, on: 'target', particles: 'runes', count: 6, shape: 'ring', radius: 0.9, direction: 'inward', attract: 0.6, life: 0.5, color: INK.magenta },
    { kind: 'burst', at: 0.1, on: 'target', particles: 'lightningSparks', count: 5, shape: 'token', direction: 'random', life: 0.25, color: '#FF9BEA', minTier: 'medium' },
  ],
});

export const effects: EffectDescriptor[] = [BUFF, DEBUFF, HEAL, MANA_GAIN, MANA_OVERLOAD];
