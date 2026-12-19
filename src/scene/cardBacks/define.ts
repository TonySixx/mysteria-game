import { catalogueEntry } from './catalog';
import type { CardBackDef, CardBackLook, CardBackSlug, CardBackTextures, Hex } from './types';

/**
 * Builds a definition for `backs/<slug>.ts` from the catalogue row (id, name, rarity, unlock)
 * plus the art. `animated` follows the look: anything that moves over time.
 */
export function defineCardBack(
  slug: CardBackSlug,
  textures: CardBackTextures,
  look: CardBackLook,
  preview: { accent: Hex; glow: Hex },
): CardBackDef {
  const entry = catalogueEntry(slug);
  const animated = Boolean(look.pulse || look.wave || look.sweep || look.flow || look.field || look.motes || look.aura);
  return { ...entry, animated, textures, look, preview };
}
