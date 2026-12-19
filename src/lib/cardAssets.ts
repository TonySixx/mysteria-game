/**
 * Name-based lookup of card art and card videos that does not care about file extensions.
 *
 * Card data uses camelCase keys (`card.image`, e.g. "earthGolem"); the files are kebab-case
 * (`src/assets/images/earth-golem.png`). When the same name exists in several formats the
 * preferred one wins (WebP before PNG/JPEG, WebM before MP4), so dropping an upscaled
 * `earth-golem.webp` next to the PNG switches all code that uses this module over to it
 * without code changes.
 *
 * The legacy screens still use the explicit imports in `components/deck/DeckBuilder.jsx`
 * (`cardImages` / `cardVideos`); keep the PNGs until those screens are retired.
 *
 * Size variants (2.0, ARCHITECTURE §6.9): `getCardArtUrl(key, 512 | 1024)` returns the upscaled
 * WebP from `src/assets/images/card-art/{512,1024}/` (copied from the owner-approved staging
 * set by `node tools/cardart/sync.mjs`); `256` and no size return the legacy file above, so 1.x
 * lookups are unchanged. A key without a variant falls back to the legacy file. Only URL strings
 * are bundled (eager `?url` globs); an image is fetched when something loads that URL, so asking
 * for 512 never downloads the 1024 file. The same lookup serves card art, tokens, hero portraits
 * and power icons, pack images and the card back (helpers below map their keys).
 */

import placeholderUrl from '../assets/images/card-art/placeholder.svg?url';

type UrlModules = Record<string, string>;

// Globs are case-sensitive, so both spellings of each extension are listed (`.PNG` from some
// exporters); name and extension are lower-cased when indexing.
const imageModules = import.meta.glob<string>('../assets/images/*.{webp,png,jpg,jpeg,WEBP,PNG,JPG,JPEG}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const videoModules = import.meta.glob<string>('../assets/videos/*.{webm,mp4,WEBM,MP4}', {
  eager: true,
  query: '?url',
  import: 'default',
});

// Upscaled variants. Literal patterns (import.meta.glob cannot take variables).
// `base` keeps the bundled keys short (`./earth-golem.webp`): the map is ~360 entries.
const variant512Modules = import.meta.glob<string>('./*.webp', {
  base: '../assets/images/card-art/512/',
  eager: true,
  query: '?url',
  import: 'default',
});

const variant1024Modules = import.meta.glob<string>('./*.webp', {
  base: '../assets/images/card-art/1024/',
  eager: true,
  query: '?url',
  import: 'default',
});

/** Earlier entries win when a name exists in more than one format. */
export const IMAGE_EXTENSION_PRIORITY = ['webp', 'png', 'jpg', 'jpeg'] as const;
export const VIDEO_EXTENSION_PRIORITY = ['webm', 'mp4'] as const;

/** 256 = the legacy file (mostly 256 px PNG); 512 and 1024 = the upscaled WebP variants. */
export type CardArtSize = 256 | 512 | 1024;
export const CARD_ART_SIZES: readonly CardArtSize[] = [256, 512, 1024];

/** Legacy card keys whose file name is not simply the kebab-case form of the key. */
const KEY_ALIASES: Readonly<Record<string, string>> = {
  coinImage: 'mana-coin',
};

/** "earthGolem" -> "earth-golem"; kebab-case names pass through unchanged. */
export function toAssetName(key: string): string {
  const alias = KEY_ALIASES[key];
  if (alias !== undefined) return alias;
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}

/**
 * Builds `name -> url` from glob results, choosing the highest-priority extension per name.
 * Names and extensions are matched case-insensitively (`Earth-Golem.PNG` is `earth-golem`).
 */
export function buildAssetIndex(modules: UrlModules, priority: readonly string[]): Map<string, string> {
  const best = new Map<string, { url: string; rank: number }>();
  for (const [path, url] of Object.entries(modules)) {
    const match = /([^/]+)\.([^./]+)$/.exec(path);
    if (!match) continue;
    const name = match[1].toLowerCase();
    const rank = priority.indexOf(match[2].toLowerCase());
    if (rank === -1) continue;
    const current = best.get(name);
    if (!current || rank < current.rank) best.set(name, { url, rank });
  }
  return new Map([...best].map(([name, { url }]) => [name, url]));
}

const imageIndex = buildAssetIndex(imageModules, IMAGE_EXTENSION_PRIORITY);
const videoIndex = buildAssetIndex(videoModules, VIDEO_EXTENSION_PRIORITY);
const variantIndex: Readonly<Record<512 | 1024, Map<string, string>>> = {
  512: buildAssetIndex(variant512Modules, ['webp']),
  1024: buildAssetIndex(variant1024Modules, ['webp']),
};

/**
 * URL of a card's art (or any image in src/assets/images), or undefined if there is none.
 * Without `size` (or with 256) this is the legacy lookup; 512/1024 return the upscaled variant
 * and fall back to the legacy file when a name has none.
 */
export function getCardArtUrl(key: string, size?: CardArtSize): string | undefined {
  const name = toAssetName(key);
  if (size === 512 || size === 1024) {
    const variant = variantIndex[size].get(name);
    if (variant !== undefined) return variant;
  }
  return imageIndex.get(name);
}

/** True when `key` has its own upscaled file at `size` (256 = the legacy file exists). */
export function hasCardArtSize(key: string, size: CardArtSize): boolean {
  const name = toAssetName(key);
  return size === 256 ? imageIndex.has(name) : variantIndex[size].has(name);
}

/**
 * Smallest variant that covers `pixels` device pixels (CSS size × devicePixelRatio) of the
 * displayed art, e.g. a 180 CSS px deck-builder tile at DPR 2 → 512.
 */
export function pickCardArtSize(pixels: number): CardArtSize {
  if (pixels <= 256) return 256;
  return pixels <= 512 ? 512 : 1024;
}

/** Shown for unknown keys (PARITY 110): a visible rune "?" on violet, never a silent card back. */
export const CARD_ART_PLACEHOLDER_URL: string = placeholderUrl;

const warned = new Set<string>();

/**
 * Like `getCardArtUrl`, but never undefined: unknown keys return `CARD_ART_PLACEHOLDER_URL`
 * and log one console warning per key (PARITY 110). Use this where something must be drawn.
 */
export function getCardArtUrlOrPlaceholder(key: string, size?: CardArtSize): string {
  const url = getCardArtUrl(key, size);
  if (url !== undefined) return url;
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(`[art] no card art for "${key}", showing the placeholder`);
  }
  return CARD_ART_PLACEHOLDER_URL;
}

/** Hero image keys of the game data (`HeroState.image`) whose files are not `<key>-hero`. */
const HERO_PORTRAIT_FILES: Readonly<Record<string, string>> = { mage: 'fire-mage-hero', frostmage: 'frost-mage-hero' };
const HERO_POWER_FILES: Readonly<Record<string, string>> = { frostmage: 'frost-mage' };

/** Asset name of a hero portrait: `mage` → `fire-mage-hero`, `priest` → `priest-hero`. */
export function heroPortraitAssetName(heroImage: string): string {
  return HERO_PORTRAIT_FILES[heroImage] ?? `${toAssetName(heroImage)}-hero`;
}

/** Asset name of a hero-power icon: `frostmage` → `frost-mage`, `mage` → `mage`. */
export function heroPowerAssetName(heroImage: string): string {
  return HERO_POWER_FILES[heroImage] ?? toAssetName(heroImage);
}

/** Hero portrait by hero image key (`HeroState.image`: mage, priest, seer, defender, warrior, frostmage). */
export function getHeroPortraitUrl(heroImage: string, size?: CardArtSize): string | undefined {
  return getCardArtUrl(heroPortraitAssetName(heroImage), size);
}

/** Hero-power icon by hero image key. */
export function getHeroPowerIconUrl(heroImage: string, size?: CardArtSize): string | undefined {
  return getCardArtUrl(heroPowerAssetName(heroImage), size);
}

/** Pack image by pack type (`basic_pack`, `premium_pack`; `basic` / `premium` also work). */
export function getPackImageUrl(packType: string, size?: CardArtSize): string | undefined {
  const name = packType.endsWith('_pack') ? packType : `${packType}_pack`;
  return getCardArtUrl(name, size);
}

/** The flat legacy card back (512 variant is 386×512, 1024 is 771×1024). */
export function getCardBackUrl(size?: CardArtSize): string | undefined {
  return getCardArtUrl('card-back', size);
}

/** URL of a card's animated art video, or undefined for cards without one. */
export function getCardVideoUrl(key: string): string | undefined {
  return videoIndex.get(toAssetName(key));
}
