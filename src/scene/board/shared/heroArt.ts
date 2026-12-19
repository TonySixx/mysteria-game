/**
 * Hero image keys (`hero.image`: mage, priest, seer, defender, warrior, frostmage) → art keys
 * understood by `cardArtCache` / `getCardArtUrl`. Same files as the 1.x HeroSelector:
 * the portrait is `<key>-hero.png`, the power icon is `<key>.png`.
 */
const PORTRAITS: Readonly<Record<string, string>> = {
  mage: 'fire-mage-hero',
  priest: 'priest-hero',
  seer: 'seer-hero',
  defender: 'defender-hero',
  warrior: 'warrior-hero',
  frostmage: 'frost-mage-hero',
};

const POWERS: Readonly<Record<string, string>> = {
  mage: 'mage',
  priest: 'priest',
  seer: 'seer',
  defender: 'defender',
  warrior: 'warrior',
  frostmage: 'frost-mage',
};

/** Crystal colour of each hero's power button (style bible: amber fire, violet holy…). */
const POWER_COLORS: Readonly<Record<string, string>> = {
  mage: '#FF9A2E',
  priest: '#B47BFF',
  seer: '#57D4FF',
  defender: '#FFD45C',
  warrior: '#FF5A4E',
  frostmage: '#8FE3FF',
};

export function heroPortraitKey(image: string): string {
  return PORTRAITS[image] ?? `${image}-hero`;
}

export function heroPowerKey(image: string): string {
  return POWERS[image] ?? image;
}

export function heroPowerColor(image: string): string {
  return POWER_COLORS[image] ?? '#A64DFF';
}
