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
  stone: { shadow: COLORS.duskSlate, mid: '#8C94C2', lit: COLORS.moonstone },
  rock: { shadow: '#1F1A45', mid: '#3B3A70', lit: '#5E6296' },
  enamel: { shadow: '#0E0B26', mid: COLORS.deepViolet, lit: '#3A2C78' },
  parchment: { shadow: '#9C7C5A', mid: '#E8D6B0', lit: '#FFF3DA' },
  leather: { shadow: '#151B33', mid: '#2C3A63', lit: '#4A5E92' },
  toon: { shadow: '#5C5C78', mid: '#FFFFFF', lit: '#FFFFFF' },
  gold: { shadow: COLORS.oldBronze, mid: COLORS.gildedGold, lit: COLORS.haloGold },
  silver: { shadow: '#5F6A8C', mid: '#C9D3E6', lit: '#F4F7FF' },
  metal: { shadow: '#1C2036', mid: '#4A5274', lit: '#8A93B8' },
  sapphire: { shadow: '#14306E', mid: '#3D8BFF', lit: '#A9D0FF' },
  amethyst: { shadow: '#3E1773', mid: '#A64DFF', lit: '#E2C2FF' },
  sunGold: { shadow: '#A8661A', mid: '#FFC93C', lit: '#FFF0B8' },
  gemAttack: { shadow: '#9A4A06', mid: COLORS.emberAmber, lit: '#FFE08A' },
  gemHealth: { shadow: '#6E0F25', mid: COLORS.heartRuby, lit: '#FF9AAE' },
  gemMana: { shadow: '#0F4E8A', mid: COLORS.manaCyan, lit: '#C8F2FF' },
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
