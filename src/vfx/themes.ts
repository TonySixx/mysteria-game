import type { Element } from '../domain/types';
import type { EmitterDirection, ParticlePreset, RampRef, ThemeColor } from './types';

/**
 * Element themes (style bible §1.6): every school recolours and re-times the same primitives.
 * A descriptor says `color: 'core'` and gets orange for fire, pale cyan for frost… so one
 * generic effect serves every element. Colours are hex strings so this file stays free of
 * three.js (the director imports `vfx/` data).
 */
export interface ElementTheme {
  /** Main energy colour. */
  core: string;
  /** Hot centre / highlight. */
  highlight: string;
  /** Trail / secondary colour. */
  trail: string;
  /** Third colour for sparks, rims and rune glyphs. */
  accent: string;
  /** Shadow tone (smoke, scorch, implosion core). */
  dark: string;
  /** Colour of floating damage numbers caused by this element. */
  number: string;
  /** Toon colour ramp (row of `ramps.png`) for flames, orbs, rings and columns. */
  ramp: Exclude<RampRef, 'element'>;
  /** Ramp of projectile ribbons (fire uses the arcane magenta rune ribbon — style bible C). */
  trailRamp: Exclude<RampRef, 'element'>;
  /** Particles of the cast / flight. */
  particles: ParticlePreset;
  /** Particles of the impact. */
  impactParticles: ParticlePreset;
  decal: 'scorch' | 'frost' | 'rune' | 'crack' | 'holyGlyph';
  /** Default flash and column looks. */
  flash: 'starburst' | 'glow' | 'cross' | 'ring';
  column: 'light' | 'fire' | 'frost' | 'shadow';
  /**
   * Motion preset applied on top of particle presets of this element: fire rises and licks,
   * frost drifts slowly, lightning jitters, shadow implodes, nature swirls.
   */
  motion: {
    /** Added to preset gravity (negative = rises). */
    gravity: number;
    /** Multiplies preset turbulence. */
    turbulence: number;
    /** Orbit around the anchor (rad/s). */
    orbit: number;
    /** Impact particles fly `radial` or get sucked `inward`. */
    impactDirection: EmitterDirection;
    /** Projectile flight-time multiplier (lightning is faster). */
    travel: number;
  };
}

export const ELEMENT_THEMES: Readonly<Record<Element, ElementTheme>> = {
  fire: {
    core: '#FF8A1F',
    highlight: '#FFF1C2',
    trail: '#E83FCB',
    accent: '#FFC93C',
    dark: '#3A0A2E',
    number: '#E2324E',
    ramp: 'fire',
    trailRamp: 'runeMagenta',
    particles: 'embers',
    impactParticles: 'embers',
    decal: 'scorch',
    flash: 'starburst',
    column: 'fire',
    motion: { gravity: -1.2, turbulence: 1.2, orbit: 0, impactDirection: 'radial', travel: 1 },
  },
  frost: {
    core: '#8FE3FF',
    highlight: '#FFFFFF',
    trail: '#57D4FF',
    accent: '#3D8BFF',
    dark: '#0B3A6B',
    number: '#E2324E',
    ramp: 'frost',
    trailRamp: 'ice',
    particles: 'snow',
    impactParticles: 'iceShards',
    decal: 'frost',
    flash: 'cross',
    column: 'frost',
    motion: { gravity: 0.6, turbulence: 0.6, orbit: 1.2, impactDirection: 'radial', travel: 1 },
  },
  lightning: {
    core: '#9FFFF5',
    highlight: '#FFFFFF',
    trail: '#2EE6D6',
    accent: '#57D4FF',
    dark: '#0E4F6B',
    number: '#E2324E',
    ramp: 'lightning',
    trailRamp: 'teal',
    particles: 'lightningSparks',
    impactParticles: 'sparks',
    decal: 'crack',
    flash: 'cross',
    column: 'light',
    motion: { gravity: 2, turbulence: 2, orbit: 0, impactDirection: 'radial', travel: 0.6 },
  },
  arcane: {
    core: '#A64DFF',
    highlight: '#F3E0FF',
    trail: '#2EE6D6',
    accent: '#E83FCB',
    dark: '#24184F',
    number: '#E2324E',
    ramp: 'arcane',
    trailRamp: 'arcane',
    particles: 'runes',
    impactParticles: 'starMotes',
    decal: 'rune',
    flash: 'starburst',
    column: 'light',
    motion: { gravity: -0.4, turbulence: 1, orbit: 2, impactDirection: 'radial', travel: 1 },
  },
  holy: {
    core: '#FFC93C',
    highlight: '#FFE9A8',
    trail: '#FFFFFF',
    accent: '#F2C14E',
    dark: '#9C6A24',
    number: '#F2C14E',
    ramp: 'holy',
    trailRamp: 'holy',
    particles: 'feathers',
    impactParticles: 'starMotes',
    decal: 'holyGlyph',
    flash: 'glow',
    column: 'light',
    motion: { gravity: -0.6, turbulence: 0.6, orbit: 1, impactDirection: 'radial', travel: 1 },
  },
  shadow: {
    core: '#8A1E7A',
    highlight: '#E83FCB',
    trail: '#24184F',
    accent: '#A64DFF',
    dark: '#120F2E',
    number: '#E2324E',
    ramp: 'shadow',
    trailRamp: 'shadow',
    particles: 'smoke',
    impactParticles: 'smoke',
    decal: 'rune',
    flash: 'ring',
    column: 'shadow',
    motion: { gravity: -0.2, turbulence: 1.4, orbit: -2.4, impactDirection: 'inward', travel: 1.1 },
  },
  nature: {
    core: '#6CF79A',
    highlight: '#E9FFD9',
    trail: '#3FA86B',
    accent: '#C8FFB0',
    dark: '#1E5B3A',
    number: '#E2324E',
    ramp: 'nature',
    trailRamp: 'nature',
    particles: 'leaves',
    impactParticles: 'leaves',
    decal: 'crack',
    flash: 'glow',
    column: 'light',
    motion: { gravity: 0.4, turbulence: 1.6, orbit: 2.6, impactDirection: 'radial', travel: 1.1 },
  },
  physical: {
    core: '#F2C14E',
    highlight: '#FFFFFF',
    trail: '#AEB6D6',
    accent: '#FFE9A8',
    dark: '#5A6192',
    number: '#E2324E',
    ramp: 'physical',
    trailRamp: 'physical',
    particles: 'sparks',
    impactParticles: 'dust',
    decal: 'crack',
    flash: 'starburst',
    column: 'light',
    motion: { gravity: 0, turbulence: 0.5, orbit: 0, impactDirection: 'radial', travel: 0.9 },
  },
};

/** Ownership colours (teal = mine, magenta = theirs) used by rims, rune circles and targeting. */
export const SIDE_COLORS = { self: '#2EE6D6', opponent: '#E83FCB' } as const;

/** Colour-blind ownership palette (ARCHITECTURE §6.12). */
export const SIDE_COLORS_COLOR_BLIND = { self: '#3D8BFF', opponent: '#FF9F1C' } as const;

/** Damage-number colours by kind (style bible §1.1). */
export const NUMBER_COLORS = { damage: '#E2324E', heal: '#6CF79A', buff: '#F2C14E', mana: '#57D4FF' } as const;

/** Rarity accent colours (style bible §1.1) for summon layers. */
export const RARITY_COLORS = { common: '#C9D3E6', uncommon: '#C9D3E6', rare: '#3D8BFF', epic: '#A64DFF', legendary: '#FFC93C' } as const;

/**
 * Resolves a colour token against a theme. Literal hex passes through; `side` needs the
 * caster's side colour (falls back to the theme accent).
 */
export function resolveThemeColor(color: ThemeColor | undefined, theme: ElementTheme, fallback: ThemeColor, sideColor?: string): string {
  const token = color ?? fallback;
  switch (token) {
    case 'core':
      return theme.core;
    case 'highlight':
      return theme.highlight;
    case 'trail':
      return theme.trail;
    case 'accent':
      return theme.accent;
    case 'dark':
      return theme.dark;
    case 'number':
      return theme.number;
    case 'side':
      return sideColor ?? theme.accent;
    case 'white':
      return '#FFFFFF';
    default:
      return token;
  }
}
