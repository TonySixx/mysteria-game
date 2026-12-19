/**
 * Hero art for the menu screens (portrait, power icon, accent colour) keyed by `HeroDef.image`
 * (mage, priest, seer, defender, warrior, frostmage). Files and sizes come from WP-CARDART's
 * `src/lib/cardAssets.ts`; this file only adds the menu accent colour and the null handling.
 */
import { getHeroPortraitUrl, getHeroPowerIconUrl, type CardArtSize } from '../../../lib/cardAssets';

/**
 * Accent per hero as a design token (CSS custom property), picked from the portrait's own light:
 * fire amber, priest's green holy light, seer's magenta, defender's sapphire runes, warrior's
 * blood red, frost cyan.
 */
const ACCENTS: Readonly<Record<string, string>> = {
  mage: 'var(--color-ember-amber)',
  priest: 'var(--color-life-green)',
  seer: 'var(--color-hex-magenta)',
  defender: 'var(--rarity-rare)',
  warrior: 'var(--color-heart-ruby)',
  frostmage: 'var(--color-mana-cyan)',
};

const DEFAULT_ACCENT = 'var(--color-arcane-teal)';

/** 256 for small avatars, 512 for medallions and the profile, 1024 for the hero spotlight. */
export type HeroArtSize = CardArtSize;

export function heroPortraitUrl(image: string | null | undefined, size: HeroArtSize = 256): string | undefined {
  return image ? getHeroPortraitUrl(image, size) : undefined;
}

export function heroPowerUrl(image: string | null | undefined, size: HeroArtSize = 256): string | undefined {
  return image ? getHeroPowerIconUrl(image, size) : undefined;
}

export function heroAccent(image: string | null | undefined): string {
  return (image && ACCENTS[image]) || DEFAULT_ACCENT;
}
