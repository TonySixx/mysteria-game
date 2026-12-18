import type { EffectDescriptor } from '../types';

/**
 * Generic effects every card can fall back to (one projectile + impact per element, melee
 * impacts, keyword pops, summon/death). Specific spells get their own files next to this one
 * (WP-VFX-CONTENT), e.g. `effects/fire.ts` exporting `spell.fireball`, `spell.hellfire`…
 * These first versions are placeholders tuned for timing, not for looks.
 */
const projectile = (element: EffectDescriptor['element'], travel = 0.45, arc = 1.2): EffectDescriptor => ({
  id: `projectile.${element}`,
  element,
  impactAt: 0.15 + travel,
  duration: 0.15 + travel + 0.7,
  layers: [
    { kind: 'castCircle', at: 0, on: 'source', duration: 0.5 },
    { kind: 'projectile', at: 0.15, from: 'source', to: 'target', travel, arc, model: 'orb', trail: 'ribbon' },
    { kind: 'flash', at: 0.15 + travel, on: 'target', duration: 0.12 },
    { kind: 'burst', at: 0.15 + travel, on: 'target', particles: 'sparks', count: 40 },
    { kind: 'shockwave', at: 0.15 + travel, on: 'target', radius: 1.6 },
  ],
});

export const effects: EffectDescriptor[] = [
  projectile('fire'),
  projectile('frost'),
  projectile('lightning', 0.2, 0.2),
  projectile('arcane'),
  projectile('holy'),
  projectile('shadow'),
  projectile('nature'),
  projectile('physical', 0.35, 0.6),
  {
    id: 'spell.fireball',
    element: 'fire',
    impactAt: 0.75,
    duration: 1.8,
    hold: 1.05,
    layers: [
      { kind: 'castCircle', at: 0, on: 'source', duration: 0.6, scale: 1.2 },
      { kind: 'projectile', at: 0.2, from: 'source', to: 'target', travel: 0.55, arc: 2.2, model: 'orb', trail: 'ribbon', scale: 1.4 },
      { kind: 'flash', at: 0.75, on: 'target', duration: 0.15 },
      { kind: 'hitStop', at: 0.75, ms: 70 },
      { kind: 'burst', at: 0.75, on: 'target', particles: 'embers', count: 90, speed: 4 },
      { kind: 'shockwave', at: 0.75, on: 'target', radius: 2.4 },
      { kind: 'decal', at: 0.75, on: 'target', decal: 'scorch', fadeAfter: 2 },
      { kind: 'screenShake', at: 0.75, level: 'medium' },
    ],
    sound: { start: 'fx.fire.cast', impact: 'fx.fire.impact' },
  },
  {
    id: 'impact.melee',
    element: 'physical',
    impactAt: 0,
    duration: 0.6,
    hold: 0.1,
    layers: [
      { kind: 'flash', at: 0, on: 'target', duration: 0.1 },
      { kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 24 },
      { kind: 'shockwave', at: 0, on: 'target', radius: 1.2 },
    ],
  },
  {
    id: 'impact.heavy',
    element: 'physical',
    impactAt: 0,
    duration: 0.8,
    hold: 0.15,
    layers: [
      { kind: 'flash', at: 0, on: 'target', duration: 0.12 },
      { kind: 'hitStop', at: 0, ms: 80 },
      { kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 50, speed: 5 },
      { kind: 'shockwave', at: 0, on: 'target', radius: 1.8 },
      { kind: 'decal', at: 0, on: 'target', decal: 'crack', fadeAfter: 1.5 },
      { kind: 'screenShake', at: 0, level: 'light' },
    ],
  },
  {
    id: 'heal.generic',
    element: 'holy',
    impactAt: 0.2,
    duration: 1.0,
    hold: 0.45,
    layers: [
      { kind: 'column', at: 0, on: 'target', duration: 0.6, height: 2 },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'starMotes', count: 30, speed: 1.5 },
    ],
  },
  {
    id: 'keyword.divineShield.pop',
    element: 'holy',
    impactAt: 0,
    duration: 0.7,
    hold: 0.2,
    layers: [
      { kind: 'custom', at: 0, impl: 'shieldShatter' },
      { kind: 'burst', at: 0, on: 'target', particles: 'crystalShards', count: 36, speed: 3 },
      { kind: 'shockwave', at: 0, on: 'target', radius: 1.4 },
    ],
  },
  {
    id: 'keyword.freeze',
    element: 'frost',
    impactAt: 0.1,
    duration: 0.9,
    hold: 0.4,
    layers: [
      { kind: 'custom', at: 0, impl: 'iceShellGrow' },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'snow', count: 30 },
    ],
  },
  {
    id: 'unit.death',
    element: 'arcane',
    impactAt: 0.3,
    duration: 1.2,
    hold: 0.6,
    layers: [
      { kind: 'hitStop', at: 0, ms: 60 },
      { kind: 'custom', at: 0, impl: 'tokenShatter' },
      { kind: 'burst', at: 0.3, on: 'target', particles: 'starMotes', count: 40, speed: 3 },
    ],
  },
  {
    id: 'unit.summon',
    element: 'arcane',
    impactAt: 0.35,
    duration: 0.9,
    hold: 0.45,
    layers: [
      { kind: 'castCircle', at: 0, on: 'target', duration: 0.7 },
      { kind: 'column', at: 0.05, on: 'target', duration: 0.35 },
      { kind: 'shockwave', at: 0.35, on: 'target', radius: 1.3 },
      { kind: 'burst', at: 0.35, on: 'target', particles: 'dust', count: 24 },
      { kind: 'screenShake', at: 0.35, level: 'light' },
    ],
  },
  {
    id: 'unit.summon.legendary',
    element: 'holy',
    impactAt: 0.9,
    duration: 2.2,
    hold: 1.2,
    layers: [
      { kind: 'slowMotion', at: 0, ms: 600 },
      { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, scale: 1.6 },
      { kind: 'column', at: 0.1, on: 'target', duration: 0.9, height: 6 },
      { kind: 'custom', at: 0.2, impl: 'godRays' },
      { kind: 'shockwave', at: 0.9, on: 'target', radius: 3 },
      { kind: 'burst', at: 0.9, on: 'target', particles: 'starMotes', count: 120, speed: 4 },
      { kind: 'screenShake', at: 0.9, level: 'medium' },
    ],
  },
];
