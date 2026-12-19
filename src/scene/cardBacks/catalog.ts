import type { CardBackRarity, CardBackSlug, CardBackUnlock } from './types';

/**
 * The nine card backs exactly as the database seeds them (mysteria-server
 * `db/migrations/20261219_a30_before-2.0_card-backs.sql`, table `public.card_backs`). The server is
 * the authority for ownership, prices and unlock rules; this copy only lets the client draw the
 * right design for an id or slug. A test checks every entry has a registered design.
 */
export interface CatalogueEntry {
  id: number;
  slug: CardBackSlug;
  name: string;
  rarity: CardBackRarity;
  unlock: CardBackUnlock;
  sortOrder: number;
}

export const CARD_BACK_CATALOGUE: readonly CatalogueEntry[] = [
  { id: 1, slug: 'sanctum-seal', name: 'Sanctum Seal', rarity: 'common', unlock: 'default', sortOrder: 1 },
  { id: 2, slug: 'moonstone-ward', name: 'Moonstone Ward', rarity: 'common', unlock: 'gold', sortOrder: 2 },
  { id: 3, slug: 'frostglass-lattice', name: 'Frostglass Lattice', rarity: 'common', unlock: 'gold', sortOrder: 3 },
  { id: 4, slug: 'ember-sigil', name: 'Ember Sigil', rarity: 'common', unlock: 'gold', sortOrder: 4 },
  { id: 5, slug: 'ley-line-conduit', name: 'Ley-Line Conduit', rarity: 'rare', unlock: 'challenge', sortOrder: 5 },
  { id: 6, slug: 'astral-astrolabe', name: 'Astral Astrolabe', rarity: 'rare', unlock: 'challenge', sortOrder: 6 },
  { id: 7, slug: 'amethyst-eclipse', name: 'Amethyst Eclipse', rarity: 'epic', unlock: 'pack_drop', sortOrder: 7 },
  { id: 8, slug: 'phoenix-pyre', name: 'Phoenix Pyre', rarity: 'epic', unlock: 'pack_drop', sortOrder: 8 },
  { id: 9, slug: 'crown-of-the-sanctum', name: 'Crown of the Sanctum', rarity: 'legendary', unlock: 'milestone', sortOrder: 9 },
];

/** Everybody owns it; shown whenever a back is unknown or missing. */
export const DEFAULT_CARD_BACK: CardBackSlug = 'sanctum-seal';

/** Older names that may still arrive (ARCHITECTURE §10.5 draft, 1.x). */
const ALIASES: Readonly<Record<string, CardBackSlug>> = {
  classic: 'sanctum-seal',
  default: 'sanctum-seal',
};

/** Anything that may identify a back: a slug, a DB id, or the server's `{ id, slug, … }` object. */
export type CardBackRef = string | number | { slug?: string | null; id?: number | null } | null | undefined;

const BY_SLUG = new Map<string, CatalogueEntry>(CARD_BACK_CATALOGUE.map((e) => [e.slug, e]));
const BY_ID = new Map<number, CatalogueEntry>(CARD_BACK_CATALOGUE.map((e) => [e.id, e]));

/** Resolves a reference to a known slug, or null when it names nothing we know. */
export function lookupCardBackSlug(ref: CardBackRef): CardBackSlug | null {
  if (ref === null || ref === undefined) return null;
  if (typeof ref === 'number') return BY_ID.get(ref)?.slug ?? null;
  if (typeof ref === 'string') {
    const key = ref.trim().toLowerCase();
    if (BY_SLUG.has(key)) return BY_SLUG.get(key)!.slug;
    if (key in ALIASES) return ALIASES[key];
    if (/^\d+$/.test(key)) return BY_ID.get(Number(key))?.slug ?? null;
    return null;
  }
  return lookupCardBackSlug(ref.slug ?? null) ?? lookupCardBackSlug(ref.id ?? null);
}

/** Like `lookupCardBackSlug`, but unknown or missing references fall back to the default back. */
export function resolveCardBackSlug(ref: CardBackRef): CardBackSlug {
  return lookupCardBackSlug(ref) ?? DEFAULT_CARD_BACK;
}

export function catalogueEntry(slug: CardBackSlug): CatalogueEntry {
  return BY_SLUG.get(slug)!;
}
