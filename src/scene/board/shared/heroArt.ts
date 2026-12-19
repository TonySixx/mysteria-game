/**
 * Hero image keys (`hero.image`: mage, priest, seer, defender, warrior, frostmage) → art keys
 * understood by `cardArtCache` / `getCardArtUrl`. Same files as the 1.x HeroSelector:
 * the portrait is `<key>-hero.png`.
 */
const PORTRAITS: Readonly<Record<string, string>> = {
  mage: 'fire-mage-hero',
  priest: 'priest-hero',
  seer: 'seer-hero',
  defender: 'defender-hero',
  warrior: 'warrior-hero',
  frostmage: 'frost-mage-hero',
};

export function heroPortraitKey(image: string): string {
  return PORTRAITS[image] ?? `${image}-hero`;
}
