import basicArt from '../../assets/images/basic_pack.png';
import premiumArt from '../../assets/images/premium_pack.png';
import type { CardPack } from '../../data';

/** Which 3D tome (`pack.basic` / `pack.premium`) and which 2D art a pack uses. */
export type PackVariant = 'basic' | 'premium';

type PackKey = Pick<CardPack, 'image' | 'name' | 'price'>;

/**
 * Maps a pack to its tome. The stable key is `card_packs.image` (`basic_pack` / `premium_pack`);
 * fallbacks: the name, then the price rank among all packs (cheapest = basic).
 */
export function packVariant(pack: PackKey, all: readonly Pick<CardPack, 'price'>[] = []): PackVariant {
  const image = pack.image.trim().toLowerCase().replace(/\.(png|webp|jpg)$/, '');
  if (image === 'premium_pack' || image === 'premium-pack' || image === 'premiumpack') return 'premium';
  if (image === 'basic_pack' || image === 'basic-pack' || image === 'basicpack') return 'basic';
  if (/premium/i.test(pack.name)) return 'premium';
  if (/basic/i.test(pack.name)) return 'basic';
  const cheapest = all.length ? Math.min(...all.map((p) => p.price)) : pack.price;
  return pack.price > cheapest ? 'premium' : 'basic';
}

/** The painted pack art (the tome of the reference) for DOM use: store, the "x3" pill. */
export function packArtUrl(variant: PackVariant): string {
  return variant === 'premium' ? premiumArt : basicArt;
}
