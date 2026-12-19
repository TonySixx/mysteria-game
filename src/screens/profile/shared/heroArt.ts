/**
 * Hero art for the menu screens (portrait, power icon, accent colour) keyed by `HeroDef.image`
 * (mage, priest, seer, defender, warrior, frostmage).
 *
 * Interim mapping until WP-CARDART's `getHeroPortraitUrl` / `getHeroPowerIconUrl` (with 512 and
 * 1024 px variants) land in `src/lib/cardAssets.ts`: every WP-MENUS-B file imports hero art from
 * here only, so the swap is this file. Same files as the 1.x HeroSelector: portrait
 * `<name>-hero.png`, power icon `<name>.png`.
 */
import { getCardArtUrl } from '../../../lib/cardAssets';

const PORTRAIT_KEYS: Readonly<Record<string, string>> = {
  mage: 'fire-mage-hero',
  priest: 'priest-hero',
  seer: 'seer-hero',
  defender: 'defender-hero',
  warrior: 'warrior-hero',
  frostmage: 'frost-mage-hero',
};

const POWER_KEYS: Readonly<Record<string, string>> = {
  mage: 'mage',
  priest: 'priest',
  seer: 'seer',
  defender: 'defender',
  warrior: 'warrior',
  frostmage: 'frost-mage',
};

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

/** Requested size is a hint (256 / 512 / 1024) for when larger variants exist. */
export type HeroArtSize = 256 | 512 | 1024;

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- `_size` picks the 512/1024 variant once it exists
export function heroPortraitUrl(image: string | null | undefined, _size: HeroArtSize = 256): string | undefined {
  if (!image) return undefined;
  return getCardArtUrl(PORTRAIT_KEYS[image] ?? `${image}-hero`);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- see heroPortraitUrl
export function heroPowerUrl(image: string | null | undefined, _size: HeroArtSize = 256): string | undefined {
  if (!image) return undefined;
  return getCardArtUrl(POWER_KEYS[image] ?? image);
}

export function heroAccent(image: string | null | undefined): string {
  return (image && ACCENTS[image]) || DEFAULT_ACCENT;
}
