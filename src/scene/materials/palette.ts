/**
 * Runtime colour palette of the "Arcane Sanctum" look (style bible §1.1, `ui/tokens.ts`):
 * three-band colour ramps per material family and the side palette (normal / colour-blind).
 * Colours are authored in sRGB hex and converted to linear once (three's working space).
 */
import { Color } from 'three';
import type { Rarity, Side } from '../../domain/types';
import { COLOR_BLIND, COLORS, RARITY_COLORS } from '../../ui/tokens';

/** Shadow / mid / lit colours of a toon ramp (sRGB hex). The mid colour is the albedo. */
export interface Ramp {
  shadow: string;
  mid: string;
  lit: string;
}

export const RAMPS = {
  // Desaturated blue-grey slate (battlefield.png floor ≈ #7A7DA4), not lilac.
  stone: { shadow: '#4A4C72', mid: '#7378A6', lit: '#9CA3C6' },
  rock: { shadow: '#1F1A45', mid: '#3B3A70', lit: '#5E6296' },
  enamel: { shadow: '#0E0B26', mid: COLORS.deepViolet, lit: '#3A2C78' },
  parchment: { shadow: '#9C7C5A', mid: '#E8D6B0', lit: '#FFF3DA' },
  leather: { shadow: '#151B33', mid: '#2C3A63', lit: '#4A5E92' },
  toon: { shadow: '#5C5C78', mid: '#FFFFFF', lit: '#FFFFFF' },
  // Rich warm orange-gold of the reference frames (mid saturation ~0.75): deep bronze shadow,
  // clearly darker than the floor's shadows so rims pop off the table; the specular line
  // (GOLD_SPEC) is the near-white top edge.
  gold: { shadow: '#7A4A1C', mid: '#C8892E', lit: '#F6C860' },
  silver: { shadow: '#5F6A8C', mid: '#C9D3E6', lit: '#F4F7FF' },
  metal: { shadow: '#1C2036', mid: '#4A5274', lit: '#8A93B8' },
  sapphire: { shadow: '#14306E', mid: '#3D8BFF', lit: '#A9D0FF' },
  amethyst: { shadow: '#3E1773', mid: '#A64DFF', lit: '#E2C2FF' },
  sunGold: { shadow: '#A8661A', mid: '#FFC93C', lit: '#FFF0B8' },
  // Gems (battlefield.png): deep two-tone facets, highlights are the white specular dot only.
  // Stat gems: deep saturated bodies, the lit facets a lighter hue of the same stone.
  gemAttack: { shadow: '#5E2606', mid: '#CC720A', lit: '#F7AE2A' },
  gemHealth: { shadow: '#46030E', mid: '#B0102A', lit: '#E0303F' },
  gemMana: { shadow: '#0B3A78', mid: '#1C78C8', lit: '#4FB2F0' },
} as const satisfies Record<string, Ramp>;

/** Frame ramp per card rarity (style bible: silver, sapphire, amethyst, sun gold). */
export function rarityRamp(rarity: Rarity | null | undefined): Ramp {
  switch (rarity) {
    case 'rare':
      return RAMPS.sapphire;
    case 'epic':
      return RAMPS.amethyst;
    case 'legendary':
      return RAMPS.sunGold;
    case 'common':
    case 'uncommon':
      return RAMPS.silver;
    default:
      return RAMPS.gold;
  }
}

export function rarityColor(rarity: Rarity | null | undefined): string {
  return rarity ? RARITY_COLORS[rarity] : COLORS.gildedGold;
}

/** Owner colours. Colour-blind mode swaps teal/magenta for blue/orange (ARCHITECTURE §6.12). */
export function sideColor(side: Side, colorBlind = false): string {
  if (colorBlind) return side === 'self' ? COLOR_BLIND.self : COLOR_BLIND.opponent;
  return side === 'self' ? COLORS.arcaneTeal : COLORS.hexMagenta;
}

/** Linear-space colour from an sRGB hex (three converts on `set` with ColorManagement on). */
export function linear(hex: string): Color {
  return new Color(hex);
}

/** Per-channel ratio `a / b` in linear space (band tints relative to the mid colour). */
export function ratio(a: string, b: string): Color {
  const ca = linear(a);
  const cb = linear(b);
  const safe = (x: number) => Math.max(x, 1e-4);
  return new Color(ca.r / safe(cb.r), ca.g / safe(cb.g), ca.b / safe(cb.b));
}
