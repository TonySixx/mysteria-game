import type { Element } from '../domain/types';
import type { ParticlePreset } from './types';

/**
 * Element themes (style bible §1.6): every school recolours the same primitives.
 * Colours are hex strings so this file stays free of three.js.
 */
export interface ElementTheme {
  /** Main energy colour. */
  core: string;
  /** Hot centre / highlight. */
  highlight: string;
  /** Trail / secondary colour. */
  trail: string;
  /** Colour of floating damage numbers caused by this element. */
  number: string;
  particles: ParticlePreset;
  impactParticles: ParticlePreset;
  decal: 'scorch' | 'frost' | 'rune' | 'crack' | 'holyGlyph';
}

export const ELEMENT_THEMES: Readonly<Record<Element, ElementTheme>> = {
  fire: { core: '#FF8A1F', highlight: '#FFF1C2', trail: '#E83FCB', number: '#E2324E', particles: 'embers', impactParticles: 'embers', decal: 'scorch' },
  frost: { core: '#8FE3FF', highlight: '#FFFFFF', trail: '#57D4FF', number: '#E2324E', particles: 'snow', impactParticles: 'iceShards', decal: 'frost' },
  lightning: { core: '#9FFFF5', highlight: '#FFFFFF', trail: '#2EE6D6', number: '#E2324E', particles: 'lightningSparks', impactParticles: 'sparks', decal: 'crack' },
  arcane: { core: '#A64DFF', highlight: '#F3E0FF', trail: '#2EE6D6', number: '#E2324E', particles: 'runes', impactParticles: 'starMotes', decal: 'rune' },
  holy: { core: '#FFC93C', highlight: '#FFE9A8', trail: '#FFFFFF', number: '#F2C14E', particles: 'feathers', impactParticles: 'starMotes', decal: 'holyGlyph' },
  shadow: { core: '#8A1E7A', highlight: '#E83FCB', trail: '#24184F', number: '#E2324E', particles: 'smoke', impactParticles: 'smoke', decal: 'rune' },
  nature: { core: '#6CF79A', highlight: '#E9FFD9', trail: '#3FA86B', number: '#E2324E', particles: 'leaves', impactParticles: 'leaves', decal: 'crack' },
  physical: { core: '#F2C14E', highlight: '#FFFFFF', trail: '#AEB6D6', number: '#E2324E', particles: 'sparks', impactParticles: 'dust', decal: 'crack' },
};

/** Ownership colours (teal = mine, magenta = theirs) used by rims, rune circles and targeting. */
export const SIDE_COLORS = { self: '#2EE6D6', opponent: '#E83FCB' } as const;
