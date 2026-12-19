import type { FONTS } from './fonts';

/**
 * Text styles matched to the reference (`&view=text` in the render lab compares them):
 * - `stat`: numbers on stat gems (attack, health, mana, armour): white classical serif digits
 *   (Cinzel Bold, as the painted reference) with a thin warm-dark outline.
 * - `label`: engraved labels on props (End Turn): Cinzel Bold with a thin dark teal outline that
 *   holds on the glowing crystal.
 * Both use 128 px SDF glyphs: thin outlines stay crisp when the text is large on screen (troika's
 * default 64 px glyphs make the edge and the outline ragged). Outline widths are a fraction of
 * the font size, so they scale with it. Explicit props override the preset.
 */
export const TEXT_PRESETS = {
  stat: { font: 'display', color: '#FFFFFF', outlineWidth: '6%', outlineColor: '#2A1206', sdfGlyphSize: 128 },
  label: { font: 'display', color: '#FFFFFF', outlineWidth: '7%', outlineColor: '#03191E', sdfGlyphSize: 128 },
} as const satisfies Record<string, { font: keyof typeof FONTS; color: string; outlineWidth: string; outlineColor: string; sdfGlyphSize: number }>;

export type TextPreset = keyof typeof TEXT_PRESETS;
