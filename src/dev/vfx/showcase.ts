import { heroRef, unitRef, type EntityRef } from '../../domain/entities';
import type { Element } from '../../domain/types';
import type { EffectDescriptor, EffectLayer, ParticlePreset } from '../../vfx/types';

/**
 * Gallery content: one entry per primitive, a theme sweep and the showcase effects. The
 * showcase descriptors are authored exactly like card effects, so they double as worked
 * examples for WP-VFX-CONTENT (README). Ids live under `gallery.*` (dev only).
 */

/** Stand-in board of the gallery: three units per side and both heroes. */
export const STAGE_UNITS = {
  self: ['s1', 's2', 's3', 's4'],
  opponent: ['o1', 'o2', 'o3', 'o4'],
} as const;

export const ME = heroRef('self');
export const FOE = heroRef('opponent');
export const S = (i: number): EntityRef => unitRef('self', STAGE_UNITS.self[i]);
export const O = (i: number): EntityRef => unitRef('opponent', STAGE_UNITS.opponent[i]);

export type GalleryAction =
  | { at: number; kind: 'fx'; effect: string | EffectDescriptor; source?: EntityRef | null; targets?: EntityRef[]; element?: Element }
  | { at: number; kind: 'number'; target: EntityRef; value: number; numberKind: 'damage' | 'heal' | 'buff' | 'mana'; variant?: 'fatigue' | 'miss' | 'debuff' }
  | { at: number; kind: 'die'; unit: EntityRef; art?: string }
  | { at: number; kind: 'shieldPop'; unit: EntityRef }
  | { at: number; kind: 'aim'; from: EntityRef; to: EntityRef; duration: number; style: 'chosen' | 'random' };

export interface GalleryEntry {
  id: string;
  group: 'Showcase' | 'Primitives' | 'Themes' | 'Readability';
  label: string;
  /** Seconds until the entry restarts when looping. */
  length: number;
  actions: GalleryAction[];
  /** Units hidden at the start (dead in this entry) — the gallery hides them after `die`. */
  dies?: string[];
  /** The frame to judge (readability check: the effect's impact peak). */
  peak?: number;
  /** Shows the persistent overlay materials on the stand-in tokens (grow, hit, pop). */
  overlays?: boolean;
}

/**
 * Readability check (owner review): every registered effect cast from a token onto a token,
 * with a "-6" popping at its impact. Judge the `peak` frame: the hit reads as a shape around the
 * hit point (≤ ~1.5 token diameters), the token art and the number stay legible.
 */
export function readabilityEntries(effects: readonly EffectDescriptor[]): GalleryEntry[] {
  return effects
    .filter((e) => !e.loop)
    .map((e) => ({
      id: `read.${e.id}`,
      group: 'Readability' as const,
      label: e.id,
      length: Math.max(1.6, e.duration + 0.6),
      peak: 0.1 + e.impactAt + 0.04,
      actions: [fx(0.1, e.id, S(1), [O(1)]), { at: 0.1 + e.impactAt, kind: 'number' as const, target: O(1), value: -6, numberKind: 'damage' as const }],
    }));
}

const fx = (at: number, effect: string | EffectDescriptor, source: EntityRef | null, targets: EntityRef[], element?: Element): GalleryAction => ({
  at,
  kind: 'fx',
  effect,
  source,
  targets,
  element,
});

const ELEMENTS: Element[] = ['fire', 'frost', 'lightning', 'arcane', 'holy', 'shadow', 'nature', 'physical'];

// ---------------------------------------------------------------- showcase descriptors

const impact = (element: Element, extra: EffectLayer[] = []): EffectDescriptor => ({
  id: `gallery.impact.${element}`,
  element,
  impactAt: 0,
  duration: 1.6,
  layers: [
    { kind: 'flash', at: 0, on: 'target', style: 'starburst', size: 1.2 },
    { kind: 'flash', at: 0, on: 'target', style: 'glow', size: 1.2, duration: 0.45 },
    { kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 40, speed: 7 },
    { kind: 'shockwave', at: 0, on: 'target', radius: 2.0 },
    { kind: 'light', at: 0, on: 'target', duration: 0.6, radius: 2.0 },
    ...extra,
  ],
});

export const GALLERY_EFFECTS: EffectDescriptor[] = [
  ...ELEMENTS.map((e) => impact(e)),
  {
    id: 'gallery.fireball',
    element: 'fire',
    impactAt: 0.75,
    duration: 2.4,
    hold: 1.0,
    sound: { start: 'spell.fire.cast', impact: 'spell.fire.impact' },
    layers: [
      { kind: 'castCircle', at: 0, on: 'source', duration: 0.95, scale: 1.05, color: '#E83FCB', style: 'rune' },
      { kind: 'burst', at: 0, on: 'source', particles: 'embers', count: 26, direction: 'up', emitFor: 0.3 },
      { kind: 'flash', at: 0.16, on: 'source', style: 'glow', size: 1.1, duration: 0.3 },
      { kind: 'projectile', at: 0.2, from: 'source', to: 'target', travel: 0.55, arc: 2.4, model: 'orb', trail: 'ribbon', scale: 1.3, curve: 1.1 },
      { kind: 'flash', at: 0.75, on: 'target', style: 'starburst', size: 1.2 },
      { kind: 'flash', at: 0.75, on: 'target', style: 'glow', size: 1.2, duration: 0.5 },
      { kind: 'hitStop', at: 0.75, ms: 70 },
      { kind: 'burst', at: 0.75, on: 'target', particles: 'embers', count: 80, speed: 6.5 },
      { kind: 'burst', at: 0.75, on: 'target', particles: 'flames', count: 18 },
      { kind: 'burst', at: 0.8, on: 'target', particles: 'smoke', count: 10 },
      { kind: 'shockwave', at: 0.75, on: 'target', radius: 2.4 },
      { kind: 'decal', at: 0.75, on: 'target', decal: 'scorch', fadeAfter: 1.1 },
      { kind: 'light', at: 0.75, on: 'target', duration: 0.8, radius: 2.4 },
      { kind: 'screenShake', at: 0.75, level: 'medium' },
    ],
  },
  {
    id: 'gallery.frostbolt',
    element: 'frost',
    impactAt: 0.6,
    duration: 2.4,
    layers: [
      { kind: 'castCircle', at: 0, on: 'source', duration: 0.8, style: 'hex' },
      { kind: 'burst', at: 0, on: 'source', particles: 'snow', count: 24, shape: 'ring', radius: 1.0, direction: 'inward', orbit: 2.5 },
      { kind: 'projectile', at: 0.15, from: 'source', to: 'target', travel: 0.45, arc: 0.9, model: 'shard', trail: 'ribbon', trailRamp: 'ice', scale: 1.2, ease: 'linear' },
      { kind: 'flash', at: 0.6, on: 'target', style: 'cross', size: 1.2 },
      { kind: 'burst', at: 0.6, on: 'target', particles: 'iceShards', count: 34 },
      { kind: 'burst', at: 0.6, on: 'target', particles: 'snow', count: 30, direction: 'radial', speed: 2.5 },
      { kind: 'shockwave', at: 0.6, on: 'target', radius: 1.8, thickness: 0.3 },
      { kind: 'custom', at: 0.62, on: 'target', impl: 'iceShellGrow' },
      { kind: 'screenShake', at: 0.6, level: 'light' },
    ],
  },
  {
    id: 'gallery.chainLightning',
    element: 'lightning',
    impactAt: 0.12,
    duration: 1.6,
    layers: [
      { kind: 'flash', at: 0, on: 'source', style: 'cross', size: 1.2 },
      { kind: 'beam', at: 0.05, from: 'source', to: 'allTargets', chain: true, stagger: 0.14, duration: 0.42, style: 'lightning', branches: 3 },
      { kind: 'flash', at: 0.08, on: 'allTargets', stagger: 0.14, style: 'starburst', size: 1.2, duration: 0.3 },
      { kind: 'burst', at: 0.08, on: 'allTargets', stagger: 0.14, particles: 'lightningSparks', count: 30 },
      { kind: 'shockwave', at: 0.08, on: 'allTargets', stagger: 0.14, radius: 1.4, duration: 0.35 },
      { kind: 'screenShake', at: 0.1, level: 'light' },
    ],
  },
  {
    id: 'gallery.arcaneMissiles',
    element: 'arcane',
    impactAt: 0.7,
    duration: 2.0,
    layers: [
      { kind: 'castCircle', at: 0, on: 'source', duration: 1.3, style: 'star', spin: 0.4 },
      { kind: 'projectile', at: 0.15, from: 'source', to: 'target', travel: 0.5, arc: 1.4, curve: -1.6, model: 'orb', trail: 'runes', scale: 0.7, impact: 'gallery.impact.arcane' },
      { kind: 'projectile', at: 0.3, from: 'source', to: 'target', travel: 0.5, arc: 0.6, curve: 1.8, model: 'orb', trail: 'runes', scale: 0.7, impact: 'gallery.impact.arcane' },
      { kind: 'projectile', at: 0.45, from: 'source', to: 'target', travel: 0.5, arc: 2.0, curve: 0.2, model: 'orb', trail: 'runes', scale: 0.7, impact: 'gallery.impact.arcane' },
    ],
  },
  {
    id: 'gallery.holyHeal',
    element: 'holy',
    impactAt: 0.35,
    duration: 2.2,
    layers: [
      { kind: 'column', at: 0, on: 'target', duration: 1.4, style: 'light', height: 4.5, radius: 0.85 },
      { kind: 'decal', at: 0, on: 'target', decal: 'holyGlyph', fadeAfter: 1.0, size: 1.4 },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'healCrosses', count: 14, direction: 'up', emitFor: 0.5 },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'feathers', count: 10, direction: 'up' },
      { kind: 'ribbon', at: 0.15, on: 'target', duration: 1.2, ramp: 'heal', turns: 2 },
      { kind: 'flash', at: 0.35, on: 'target', style: 'glow', size: 1.2, color: '#FFF4C8' },
    ],
  },
  {
    id: 'gallery.shadowDrain',
    element: 'shadow',
    impactAt: 0.5,
    duration: 2.2,
    layers: [
      { kind: 'castCircle', at: 0, on: 'target', duration: 1.2, style: 'star', color: '#B678FF', spin: -0.5 },
      { kind: 'beam', at: 0.1, from: 'target', to: 'source', duration: 1.0, style: 'shadow', width: 0.5 },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'skulls', count: 6, direction: 'up' },
      { kind: 'burst', at: 0.1, on: 'source', particles: 'glowMotes', count: 40, shape: 'sphere', radius: 1.4, direction: 'inward', emitFor: 0.8, color: '#B678FF' },
      { kind: 'column', at: 0.45, on: 'source', duration: 0.8, style: 'shadow', height: 2.6, radius: 0.9 },
      { kind: 'flash', at: 0.5, on: 'target', style: 'ring', size: 1.2, color: '#B678FF' },
    ],
  },
  {
    id: 'gallery.aoeWave',
    element: 'fire',
    impactAt: 0.45,
    duration: 2.4,
    layers: [
      { kind: 'castCircle', at: 0, on: 'targetSide', duration: 0.7, scale: 2.2, style: 'rune' },
      { kind: 'shockwave', at: 0.35, on: 'targetSide', radius: 6.5, duration: 0.7, thickness: 0.12 },
      { kind: 'burst', at: 0.35, on: 'targetSide', particles: 'flames', count: 60, shape: 'disc', radius: 4.5, direction: 'up' },
      { kind: 'flash', at: 0.45, on: 'allTargets', stagger: 0.07, style: 'starburst', size: 1.2 },
      { kind: 'burst', at: 0.45, on: 'allTargets', stagger: 0.07, particles: 'embers', count: 40 },
      { kind: 'decal', at: 0.45, on: 'allTargets', stagger: 0.07, decal: 'scorch', fadeAfter: 1.2 },
      { kind: 'screenShake', at: 0.45, level: 'heavy' },
      { kind: 'hitStop', at: 0.45, ms: 60 },
    ],
  },
  ...(['common', 'rare', 'epic', 'legendary'] as const).map(
    (rarity, i): EffectDescriptor => ({
      id: `gallery.summon.${rarity}`,
      element: rarity === 'legendary' ? 'holy' : 'arcane',
      impactAt: 0.25 + i * 0.1,
      duration: 1.8 + i * 0.4,
      layers: [
        { kind: 'shockwave', at: 0.25 + i * 0.1, on: 'target', radius: 1.6 + i * 0.5, color: rarity === 'common' ? '#E8E2D0' : rarity === 'rare' ? '#3D8BFF' : rarity === 'epic' ? '#A64DFF' : '#FFC93C' },
        { kind: 'burst', at: 0.25 + i * 0.1, on: 'target', particles: 'dust', count: 16 + i * 6, shape: 'ring', radius: 0.9 },
        ...(i >= 1
          ? ([
              { kind: 'castCircle', at: 0, on: 'target', duration: 1.0 + i * 0.3, style: i === 3 ? 'holy' : 'rune', color: i === 1 ? '#3D8BFF' : i === 2 ? '#A64DFF' : '#FFC93C' },
              { kind: 'burst', at: 0.25 + i * 0.1, on: 'target', particles: 'glowMotes', count: 20 * i, direction: 'up', color: i === 1 ? '#3D8BFF' : i === 2 ? '#A64DFF' : '#FFC93C' },
            ] satisfies EffectLayer[])
          : []),
        ...(i >= 2
          ? ([
              { kind: 'column', at: 0.15, on: 'target', duration: 0.9, style: 'light', height: 3.5 + i, color: i === 2 ? '#C79BFF' : '#FFE7A3' },
              { kind: 'screenShake', at: 0.25 + i * 0.1, level: i === 3 ? 'heavy' : 'medium' },
            ] satisfies EffectLayer[])
          : []),
        ...(i === 3
          ? ([
              { kind: 'custom', at: 0.2, on: 'target', impl: 'godRays' },
              { kind: 'ribbon', at: 0.3, on: 'target', duration: 1.2, ramp: 'shieldGold', runes: true, turns: 2.2, radius: 1.1 },
              { kind: 'slowMotion', at: 0.55, ms: 350 },
            ] satisfies EffectLayer[])
          : []),
      ],
    }),
  ),
  {
    id: 'gallery.attack',
    element: 'physical',
    impactAt: 0,
    duration: 1.2,
    layers: [
      { kind: 'flash', at: 0, on: 'target', style: 'starburst', size: 1.2, color: '#FFE2A8' },
      { kind: 'burst', at: 0, on: 'target', particles: 'sparks', count: 36, direction: 'forward', spread: 70, speed: 7 },
      { kind: 'burst', at: 0, on: 'target', particles: 'dust', count: 12, shape: 'ring', radius: 0.8 },
      { kind: 'shockwave', at: 0, on: 'target', radius: 1.5, duration: 0.35 },
      { kind: 'hitStop', at: 0, ms: 55 },
      { kind: 'screenShake', at: 0, level: 'light' },
    ],
  },
  {
    id: 'gallery.shield',
    element: 'holy',
    impactAt: 1.2,
    duration: 2.4,
    layers: [
      { kind: 'overlay', at: 0, on: 'target', overlay: 'divineShield', action: 'gain' },
      { kind: 'overlay', at: 0.9, on: 'target', overlay: 'divineShield', action: 'hit' },
      { kind: 'overlay', at: 1.7, on: 'target', overlay: 'divineShield', action: 'pop' },
    ],
  },
  {
    id: 'gallery.death',
    element: 'shadow',
    impactAt: 0.3,
    duration: 1.2,
    layers: [
      { kind: 'shatter', at: 0, on: 'target', burstAt: 0.3 },
      { kind: 'burst', at: 0, on: 'target', particles: 'glowMotes', count: 18, shape: 'ring', radius: 0.9, direction: 'inward', color: '#B678FF' },
    ],
  },
  {
    id: 'gallery.buff',
    element: 'holy',
    impactAt: 0.4,
    duration: 1.6,
    layers: [
      { kind: 'ribbon', at: 0, on: 'target', duration: 1.1, ramp: 'shieldGold', runes: true },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'starMotes', count: 22, direction: 'up', emitFor: 0.4 },
      { kind: 'flash', at: 0.4, on: 'target', style: 'glow', size: 1.2 },
      { kind: 'light', at: 0, on: 'target', duration: 1.0, radius: 1.5 },
    ],
  },
  {
    id: 'gallery.debuff',
    element: 'shadow',
    impactAt: 0.5,
    duration: 1.6,
    layers: [
      { kind: 'ribbon', at: 0, on: 'target', duration: 1.1, ramp: 'poison', direction: 'down' },
      { kind: 'burst', at: 0.1, on: 'target', particles: 'smoke', count: 10, direction: 'up' },
      { kind: 'flash', at: 0.5, on: 'target', style: 'ring', size: 1.2 },
    ],
  },
];

// ---------------------------------------------------------------- primitive entries

const PRESETS: ParticlePreset[] = [
  'embers', 'sparks', 'snow', 'iceShards', 'starMotes', 'feathers', 'smoke', 'leaves', 'dust',
  'runes', 'crystalShards', 'lightningSparks', 'flames', 'glowMotes', 'rocks', 'hexShards', 'healCrosses', 'skulls',
];

const prim = (id: string, label: string, length: number, layers: EffectLayer[], targets: EntityRef[] = [O(1)], element: Element = 'arcane', source: EntityRef = ME): GalleryEntry => ({
  id,
  group: 'Primitives',
  label,
  length,
  actions: [fx(0.1, { id: `gallery.prim.${id}`, element, impactAt: 0, duration: length, layers }, source, targets)],
});

const ALL_UNITS = [S(0), S(1), S(2), S(3), O(0), O(1), O(2), O(3)];

export const GALLERY_ENTRIES: GalleryEntry[] = [
  // Showcase
  { id: 'fireball', group: 'Showcase', label: 'Fireball', length: 2.6, actions: [fx(0.1, 'gallery.fireball', ME, [O(1)]), { at: 0.85, kind: 'number', target: O(1), value: -6, numberKind: 'damage' }] },
  { id: 'frostbolt', group: 'Showcase', label: 'Frost bolt + freeze', length: 2.6, actions: [fx(0.1, 'gallery.frostbolt', ME, [O(2)]), { at: 0.7, kind: 'number', target: O(2), value: -3, numberKind: 'damage' }] },
  { id: 'chain', group: 'Showcase', label: 'Chain lightning', length: 2.0, actions: [fx(0.1, 'gallery.chainLightning', ME, [O(0), O(1), O(2), O(3)])] },
  { id: 'missiles', group: 'Showcase', label: 'Arcane missiles', length: 2.2, actions: [fx(0.1, 'gallery.arcaneMissiles', ME, [O(2)])] },
  { id: 'heal', group: 'Showcase', label: 'Holy heal column', length: 2.4, actions: [fx(0.1, 'gallery.holyHeal', ME, [S(1)]), { at: 0.5, kind: 'number', target: S(1), value: 4, numberKind: 'heal' }] },
  { id: 'drain', group: 'Showcase', label: 'Shadow drain', length: 2.4, actions: [fx(0.1, 'gallery.shadowDrain', ME, [O(2)])] },
  { id: 'aoe', group: 'Showcase', label: 'AoE wave', length: 2.6, actions: [fx(0.1, 'gallery.aoeWave', ME, [O(0), O(1), O(2), O(3)])] },
  ...(['common', 'rare', 'epic', 'legendary'] as const).map(
    (r, i): GalleryEntry => ({ id: `summon-${r}`, group: 'Showcase', label: `Summon ${r}`, length: 2.2 + i * 0.4, actions: [fx(0.1, `gallery.summon.${r}`, null, [S(i)])] }),
  ),
  { id: 'attack', group: 'Showcase', label: 'Attack impact', length: 1.4, actions: [fx(0.2, 'gallery.attack', S(1), [O(1)]), { at: 0.25, kind: 'number', target: O(1), value: -5, numberKind: 'damage' }] },
  {
    id: 'aim',
    group: 'Showcase',
    label: 'Aim ribbon (theirs chosen, mine chosen, random)',
    length: 3.2,
    actions: [
      { at: 0.1, kind: 'aim', from: { kind: 'hero', side: 'opponent' }, to: S(1), duration: 1.4, style: 'chosen' },
      { at: 1.0, kind: 'fx', effect: 'gallery.fireball', source: { kind: 'hero', side: 'opponent' }, targets: [S(1)] },
      { at: 1.6, kind: 'aim', from: ME, to: O(2), duration: 1.3, style: 'chosen' },
      { at: 1.8, kind: 'aim', from: ME, to: O(0), duration: 1.2, style: 'random' },
    ],
  },
  { id: 'overlays', group: 'Showcase', label: 'Overlays (shield, frost, stealth, silence, auras)', length: 3.8, actions: [], overlays: true },
  { id: 'shield', group: 'Showcase', label: 'Shield gain / hit / pop', length: 2.6, actions: [fx(0.1, 'gallery.shield', null, [S(2)])] },
  {
    id: 'death',
    group: 'Showcase',
    label: 'Death shatter',
    length: 2.0,
    dies: ['o2'],
    actions: [fx(0.1, 'gallery.death', null, [O(2)]), { at: 0.4, kind: 'die', unit: O(2) }],
  },
  { id: 'buff', group: 'Showcase', label: 'Buff / debuff', length: 1.8, actions: [fx(0.1, 'gallery.buff', null, [S(1)]), fx(0.1, 'gallery.debuff', null, [O(1)]), { at: 0.5, kind: 'number', target: S(1), value: 2, numberKind: 'buff' }] },

  // Themes: the same generic projectile + impact recoloured by every element.
  {
    id: 'themes',
    group: 'Themes',
    label: 'All 8 elements',
    length: 2.2,
    actions: ELEMENTS.map((e, i) =>
      fx(0.1 + i * 0.08, { id: `gallery.theme.${e}`, element: e, impactAt: 0.65, duration: 1.8, layers: [
        { kind: 'projectile', at: 0, from: 'source', to: 'target', travel: 0.6, arc: 1.6, model: 'orb', trail: 'ribbon' },
        { kind: 'effect', at: 0.6, effect: `gallery.impact.${e}`, on: 'target' },
      ] }, i < 4 ? S(i) : O(i - 4), [i < 4 ? O(i) : S(i - 4)], e),
    ),
  },

  // Primitives
  {
    id: 'numbers',
    group: 'Primitives',
    label: 'Numbers (damage, heal, buff, mana, stacked)',
    length: 1.8,
    actions: [
      { at: 0.1, kind: 'number', target: O(1), value: -6, numberKind: 'damage' },
      { at: 0.1, kind: 'number', target: S(0), value: 4, numberKind: 'heal' },
      { at: 0.1, kind: 'number', target: S(2), value: 2, numberKind: 'buff' },
      { at: 0.1, kind: 'number', target: ME, value: 1, numberKind: 'mana' },
      { at: 0.1, kind: 'number', target: O(3), value: -3, numberKind: 'damage' },
      { at: 0.25, kind: 'number', target: O(3), value: -12, numberKind: 'damage' },
      { at: 0.1, kind: 'number', target: FOE, value: -10, numberKind: 'damage' },
      { at: 0.1, kind: 'number', target: S(3), value: -2, numberKind: 'buff', variant: 'debuff' },
      { at: 0.1, kind: 'number', target: O(0), value: 0, numberKind: 'damage', variant: 'miss' },
      { at: 0.1, kind: 'number', target: O(2), value: -3, numberKind: 'damage', variant: 'fatigue' },
    ],
  },
  prim('castCircle', 'Cast circles (rune / holy / hex / star)', 2.0, [
    { kind: 'castCircle', at: 0, on: { world: [-4.2, 0, 0] }, duration: 1.8, style: 'rune' },
    { kind: 'castCircle', at: 0, on: { world: [-1.4, 0, 0] }, duration: 1.8, style: 'holy', color: '#FFD66B' },
    { kind: 'castCircle', at: 0, on: { world: [1.4, 0, 0] }, duration: 1.8, style: 'hex', color: '#57D4FF' },
    { kind: 'castCircle', at: 0, on: { world: [4.2, 0, 0] }, duration: 1.8, style: 'star', color: '#B678FF' },
  ]),
  prim('projectiles', 'Projectiles (orb, bolt, shard, arrow, skull, leaf)', 1.6, [
    { kind: 'projectile', at: 0, from: { world: [-5, 0.6, 2.5] }, to: { world: [-5, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'orb', trail: 'ribbon' },
    { kind: 'projectile', at: 0, from: { world: [-3, 0.6, 2.5] }, to: { world: [-3, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'bolt', trail: 'sparks' },
    { kind: 'projectile', at: 0, from: { world: [-1, 0.6, 2.5] }, to: { world: [-1, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'shard', trail: 'ribbon', trailRamp: 'ice' },
    { kind: 'projectile', at: 0, from: { world: [1, 0.6, 2.5] }, to: { world: [1, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'arrow', trail: 'sparks' },
    { kind: 'projectile', at: 0, from: { world: [3, 0.6, 2.5] }, to: { world: [3, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'skull', trail: 'smoke' },
    { kind: 'projectile', at: 0, from: { world: [5, 0.6, 2.5] }, to: { world: [5, 0.6, -2.5] }, travel: 1.2, arc: 1.2, model: 'leaf', trail: 'runes', spiral: { radius: 0.4, turns: 3 } },
  ]),
  prim('beams', 'Beams (lightning, holy, arcane, shadow)', 1.4, [
    { kind: 'beam', at: 0, from: { world: [-4.5, 0.6, 2.5] }, to: { world: [-4.5, 0.6, -2.5] }, duration: 1.2, style: 'lightning' },
    { kind: 'beam', at: 0, from: { world: [-1.5, 0.6, 2.5] }, to: { world: [-1.5, 0.6, -2.5] }, duration: 1.2, style: 'holy' },
    { kind: 'beam', at: 0, from: { world: [1.5, 0.6, 2.5] }, to: { world: [1.5, 0.6, -2.5] }, duration: 1.2, style: 'arcane' },
    { kind: 'beam', at: 0, from: { world: [4.5, 0.6, 2.5] }, to: { world: [4.5, 0.6, -2.5] }, duration: 1.2, style: 'shadow' },
  ]),
  {
    id: 'particles',
    group: 'Primitives',
    label: 'Particle presets (18)',
    length: 2.2,
    actions: PRESETS.map((p, i) =>
      fx(0.1, { id: `gallery.preset.${p}`, element: 'fire', impactAt: 0, duration: 2, layers: [{ kind: 'burst', at: 0, on: { world: [-6 + (i % 6) * 2.4, 0.4, -3 + Math.floor(i / 6) * 3] }, particles: p, count: 36 }] }, null, []),
    ),
  },
  prim('rings', 'Shockwaves (ground / upright / dome) and flashes', 1.4, [
    { kind: 'shockwave', at: 0, on: { world: [-4, 0, -1.5] }, radius: 2.2 },
    { kind: 'shockwave', at: 0, on: { world: [0, 0.8, -1.5] }, radius: 1.5, style: 'upright' },
    { kind: 'shockwave', at: 0, on: { world: [4, 0.8, -1.5] }, radius: 1.5, style: 'dome' },
    { kind: 'flash', at: 0, on: { world: [-4.5, 0.6, 1.8] }, style: 'starburst', size: 1.2 },
    { kind: 'flash', at: 0, on: { world: [-1.5, 0.6, 1.8] }, style: 'glow', size: 1.2 },
    { kind: 'flash', at: 0, on: { world: [1.5, 0.6, 1.8] }, style: 'cross', size: 1.2 },
    { kind: 'flash', at: 0, on: { world: [4.5, 0.6, 1.8] }, style: 'ring', size: 1.2 },
  ], [], 'fire'),
  prim('inked', 'Inked impacts at full scale (starburst + ray fan, 2.2 token radii, 0.25 s)', 1.2, [
    { kind: 'flash', at: 0, on: { world: [-2.4, 0.6, 1.5] }, style: 'starburst', size: 1.76, duration: 0.25 },
    { kind: 'flash', at: 0, on: { world: [2.4, 0.6, 1.5] }, style: 'rays', size: 1.76, duration: 0.25, rays: 16 },
    { kind: 'flash', at: 0, on: { world: [0, 0.6, -1.5] }, style: 'rays', size: 1.4, duration: 0.25, color: '#FFB347' },
    { kind: 'flash', at: 0, on: { world: [0, 0.6, -1.5] }, style: 'starburst', size: 1.0, duration: 0.25 },
  ], [], 'fire'),
  prim('decals', 'Decals (scorch, frost, rune, crack, holy glyph, light pool)', 2.6, [
    { kind: 'decal', at: 0, on: { world: [-5, 0, 0] }, decal: 'scorch', fadeAfter: 1.6 },
    { kind: 'decal', at: 0, on: { world: [-3, 0, 0] }, decal: 'frost', fadeAfter: 1.6 },
    { kind: 'decal', at: 0, on: { world: [-1, 0, 0] }, decal: 'rune', fadeAfter: 1.6 },
    { kind: 'decal', at: 0, on: { world: [1, 0, 0] }, decal: 'crack', fadeAfter: 1.6 },
    { kind: 'decal', at: 0, on: { world: [3, 0, 0] }, decal: 'holyGlyph', fadeAfter: 1.6, color: '#FFD66B' },
    { kind: 'decal', at: 0, on: { world: [5, 0, 0] }, decal: 'lightPool', fadeAfter: 1.6 },
  ], [], 'fire'),
  prim('columns', 'Columns (light, fire, frost, shadow) and god-rays', 2.0, [
    { kind: 'column', at: 0, on: { world: [-4.5, 0, 0] }, duration: 1.8, style: 'light' },
    { kind: 'column', at: 0, on: { world: [-1.5, 0, 0] }, duration: 1.8, style: 'fire' },
    { kind: 'column', at: 0, on: { world: [1.5, 0, 0] }, duration: 1.8, style: 'frost' },
    { kind: 'column', at: 0, on: { world: [4.5, 0, 0] }, duration: 1.8, style: 'shadow' },
    { kind: 'godRays', at: 0, on: { world: [0, 0.8, -3.5] }, duration: 1.8, size: 3 },
  ], [], 'holy'),
  prim('ribbons', 'Ribbons (up, runes, down)', 1.6, [
    { kind: 'ribbon', at: 0, on: 'allTargets', duration: 1.4, ramp: 'heal' },
  ], [S(0), S(1), S(2)], 'holy'),
  prim('overlays', 'Overlay signals (shield, frost, taunt, stealth, silence)', 1.6, [
    { kind: 'overlay', at: 0, on: { world: [-4, 0.3, 0] }, overlay: 'divineShield', action: 'pop' },
    { kind: 'overlay', at: 0, on: { world: [-2, 0.3, 0] }, overlay: 'frostShell', action: 'pop' },
    { kind: 'overlay', at: 0, on: { world: [0, 0.3, 0] }, overlay: 'taunt', action: 'gain' },
    { kind: 'overlay', at: 0, on: { world: [2, 0.3, 0] }, overlay: 'stealth', action: 'gain' },
    { kind: 'overlay', at: 0, on: { world: [4, 0.3, 0] }, overlay: 'silence', action: 'gain' },
  ], []),
  {
    id: 'allTargets',
    group: 'Primitives',
    label: 'One instance, 8 staggered impacts (A6)',
    length: 2.0,
    actions: [fx(0.1, { id: 'gallery.prim.fan', element: 'lightning', impactAt: 0.1, duration: 1.6, layers: [
      { kind: 'flash', at: 0.1, on: 'allTargets', stagger: 0.06, style: 'starburst', size: 1.1 },
      { kind: 'burst', at: 0.1, on: 'allTargets', stagger: 0.06, particles: 'lightningSparks', count: 20 },
      { kind: 'shockwave', at: 0.1, on: 'allTargets', stagger: 0.06, radius: 1.3 },
    ] }, null, ALL_UNITS)],
  },
];
