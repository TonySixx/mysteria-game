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
 */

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

/** Earlier entries win when a name exists in more than one format. */
export const IMAGE_EXTENSION_PRIORITY = ['webp', 'png', 'jpg', 'jpeg'] as const;
export const VIDEO_EXTENSION_PRIORITY = ['webm', 'mp4'] as const;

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

/** URL of a card's art (or any image in src/assets/images), or undefined if there is none. */
export function getCardArtUrl(key: string): string | undefined {
  return imageIndex.get(toAssetName(key));
}

/** URL of a card's animated art video, or undefined for cards without one. */
export function getCardVideoUrl(key: string): string | undefined {
  return videoIndex.get(toAssetName(key));
}
