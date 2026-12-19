/**
 * Focal point and zoom of every art shown in a ROUND window: board tokens, hero medallions and
 * hero-power buttons (WP-CARDART, ARCHITECTURE §6.9, style bible risk 7). The window is the
 * circle inscribed in the art quad; the art shader (`scene/materials/artMaterial.ts`) samples
 * `centre + (uv - 0.5) / zoom` with `zoom = max(scale, 1)` and the centre clamped so the window
 * never leaves the image.
 *
 * Every entry was chosen by eye on contact sheets with the window drawn over the art, so that
 * heads and faces sit well inside the circle (inside the rim bevel, clear of the attack/health
 * gems): `python tools/cardart/qa_sheet.py --mode review`. The QA sheet of the result is
 * `python tools/cardart/qa_sheet.py` (full art + the token as the shader draws it). New art
 * needs an entry here; a test fails until it has one.
 *
 * Table values are IMAGE coordinates: x from the left, y DOWN from the top edge (as seen on the
 * sheets), 0..1, plus `scale` >= 1. `getCardArtFocus` converts y to texture UV (y up, three.js
 * textures with flipY) because that is what the shader expects.
 */
import { heroPortraitAssetName, toAssetName } from './cardAssets';

/** Focus in texture UV space (x right, y UP), `scale` >= 1 zooms in. Same shape as `ArtFocus`. */
export interface CardArtFocus {
  x: number;
  y: number;
  scale: number;
}

export const DEFAULT_CARD_ART_FOCUS: Readonly<CardArtFocus> = Object.freeze({ x: 0.5, y: 0.5, scale: 1 });

/** [x, y DOWN from the top, scale] in image coordinates. */
type FocusEntry = readonly [x: number, yDown: number, scale: number];

/** Reviewed: the whole art works in the circle as it is. */
const C: FocusEntry = [0.5, 0.5, 1];

/** Art that is never shown in a round window (rectangular UI images). */
export const NO_ROUND_WINDOW: readonly string[] = ['basic_pack', 'premium_pack', 'card-back'];

/** Every card, token, hero portrait and hero-power icon (asset names, kebab-case). */
export const CARD_ART_FOCUS_TABLE: Readonly<Record<string, FocusEntry>> = {
  'aggressive-warrior': C,
  ambush: C,
  ambusher: C,
  'ancient-colossus': C,
  'ancient-guardian': C,
  'ancient-protector': C,
  'angel-guardian': C,
  'arcane-berserker': [0.5, 0.45, 1.15], // small figure: zoom on head and torso
  'arcane-explosion': C,
  'arcane-familiar': C,
  'arcane-guardian': C,
  'arcane-intellect': C,
  'arcane-protector': C,
  'arcane-scholar': C,
  'arcane-storm': C,
  'arcane-summoner': C,
  'arcane-wisp': C,
  'armored-elephant': C,
  'assassin-scout': C,
  'balanced-warrior': C,
  'battle-cry': C,
  'battle-mage': [0.45, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'bee-guardian': C,
  'blind-assassin': C,
  'blood-cultist': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'blood-knight': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'celestial-healer': C,
  'chaos-imp': C,
  'chaos-lord': C,
  'charging-knight': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  counterspell: C,
  'crystal-guardian': C,
  'cursed-imp': C,
  'cursed-warrior': C,
  'dark-scholar': C,
  'death-prophet': [0.6, 0.4, 1.25], // head top right
  'death-touch': C,
  defender: C,
  'defender-hero': [0.5, 0.4, 1.25], // hero bust
  'defensive-scout': C,
  'desperate-scout': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'divine-formation': C,
  'divine-healer': [0.55, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'divine-protector': [0.48, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'divine-squire': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  duck: C,
  'earth-golem': C,
  'echo-warrior': C,
  elendralis: [0.46, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'elven-commander': C,
  'eternal-wanderer': [0.45, 0.5, 1.25], // small figure: zoom in
  'explosive-trap': C,
  'fate-token': C,
  'fire-dragon': C,
  'fire-elemental': C,
  'fire-mage-hero': [0.47, 0.4, 1.25], // hero bust, both flaming hands stay inside
  fireball: C,
  'flame-warrior': C,
  'freezing-dragon': C,
  'friendly-spirit': C,
  'frost-giant': C,
  'frost-harvester': C,
  'frost-knight': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'frost-mage': C,
  'frost-mage-hero': [0.53, 0.42, 1.2], // hero bust
  'frost-overseer': C,
  'frost-spirit': C,
  'frost-warden': C,
  frostbolt: C,
  'glacial-burst': C,
  'guardian-totem': C,
  'hand-of-fate': C,
  'healing-acolyte': C,
  'healing-sentinel': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'healing-touch': C,
  'healing-wisp': [0.44, 0.45, 1.15], // head left of centre
  hellfire: C,
  'holy-defender': [0.48, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'holy-elemental': C,
  'holy-nova': C,
  'holy-strike': C,
  'ice-revenant': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'inferno-wave': C,
  'lava-golem': C,
  'legion-commander': [0.48, 0.39, 1.3], // head at the very top
  'life-drainer': C,
  'light-champion': [0.5, 0.39, 1.3], // head at the very top
  'lightning-bolt': C,
  'lone-protector': [0.45, 0.4, 1.25], // head top left
  mage: C,
  'magic-arrows': C,
  'mana-benefactor': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'mana-coin': C,
  'mana-collector': C,
  'mana-crystal': C,
  'mana-fusion': C,
  'mana-golem': C,
  'mana-golem-elite': C,
  'mana-leech': [0.56, 0.45, 1.15], // head top right
  'mana-siphon': C,
  'mana-surge': C,
  'mana-vampire': C,
  'mana-wyrm': C,
  'mass-dispel': C,
  'mass-fortification': C,
  'merciful-protector': C,
  'mind-control': C,
  'mind-copy': C,
  'mind-mimic': [0.5, 0.45, 1.2], // small figure: zoom in
  'mind-theft': C,
  'mirror-entity': C,
  'mirror-image': C,
  'mountain-giant': C,
  'mystic-chronicler': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'mystic-reversal': C,
  'nimble-sprite': C,
  'overloading-giant': C,
  'phantom-mirage': C,
  phoenix: C,
  'phoenix-hatchling': C,
  'polymorph-wave': C,
  'pride-hunter': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  priest: C,
  'priest-hero': [0.5, 0.42, 1.2], // hero bust
  'radiant-protector': [0.47, 0.4, 1.25], // head at the very top
  'raging-berserker': C,
  recruit: [0.5, 0.4, 1.25], // small figure, head at the top
  'rookie-guard': [0.45, 0.4, 1.25], // head top left
  'rune-defender': C,
  'runic-warden': [0.45, 0.4, 1.25], // head top left
  'sacred-defender': [0.47, 0.4, 1.25], // head at the very top
  'sacred-dragon': C,
  'sacrifice-pact': C,
  'secret-card': C,
  seer: C,
  'seer-hero': C,
  'shadow-assassin': [0.48, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'shadow-priest': C,
  'shield-bearer': [0.48, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'shield-breaker': C,
  'silence-assassin': C,
  'sleeping-giant': C,
  'sneaky-infiltrator': C,
  'soothing-return': C,
  'soul-collector': [0.56, 0.55, 1.15], // skull right of centre, clear of the health gem
  'soul-exchange': C,
  'soul-guardian': C,
  'soul-harvester': C,
  'source-healing': C,
  'spell-breaker': C,
  'spell-reflector': C,
  'spell-seeker': C,
  'spell-weaver': [0.53, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  spirit: [0.5, 0.5, 1.2], // small subject: zoom in
  'spirit-guardian': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'spirit-healer': C,
  'spirit-summoner': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'stone-guardian': C,
  'swift-guardian': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'tactical-scout': [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'taunt-collector': [0.4, 0.45, 1.25], // head far left
  'time-weaver': C,
  'tiny-protector': C,
  'twilight-guardian': C,
  'twin-blade': [0.56, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'unity-strike': C,
  'unity-warrior': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'vigilant-guard': [0.55, 0.45, 1.2], // small figure right of centre
  warrior: C,
  'warrior-hero': C,
  'water-elemental': C,
  'wisdom-seeker': [0.47, 0.42, 1.2], // head near the top edge: zoom in and move the window up
  'wise-oracle': C,
  'wolf-warrior': C,
  zoxus: [0.5, 0.42, 1.2], // head near the top edge: zoom in and move the window up
};

const toUv = ([x, yDown, scale]: FocusEntry): CardArtFocus => ({ x, y: 1 - yDown, scale });

/**
 * Focus of a card / token art for the round window, by card key (`earthGolem`) or asset name
 * (`earth-golem`). Unknown keys get the centred default.
 */
export function getCardArtFocus(key: string): CardArtFocus {
  const name = toAssetName(key);
  return Object.hasOwn(CARD_ART_FOCUS_TABLE, name) ? toUv(CARD_ART_FOCUS_TABLE[name]) : { ...DEFAULT_CARD_ART_FOCUS };
}

/** Focus of a hero portrait by hero image key (`mage`, `frostmage`, …; `HeroState.image`). */
export function getHeroPortraitFocus(heroImage: string): CardArtFocus {
  return getCardArtFocus(heroPortraitAssetName(heroImage));
}

/** True when the art has a reviewed entry (the default centred framing counts). */
export function hasCardArtFocus(key: string): boolean {
  return Object.hasOwn(CARD_ART_FOCUS_TABLE, toAssetName(key));
}

/**
 * The same framing for a DOM element showing the art as a background image in a round window
 * (`border-radius: 50%`, square box): `style={{ backgroundImage: `url(${url})`, ...getCardArtFocusCss(key) }}`.
 * Matches the shader: zoom `scale`, window centre clamped inside the image.
 */
export function getCardArtFocusCss(key: string): { backgroundSize: string; backgroundPosition: string } {
  const name = toAssetName(key);
  const [x, yDown, scale] = Object.hasOwn(CARD_ART_FOCUS_TABLE, name) ? CARD_ART_FOCUS_TABLE[name] : C;
  const zoom = Math.max(scale, 1);
  if (zoom === 1) return { backgroundSize: '100% 100%', backgroundPosition: '50% 50%' };
  const half = 0.5 / zoom;
  // background-position p%: image offset = (box - image) * p, image = zoom * box.
  const pct = (centre: number) => {
    const c = Math.min(Math.max(centre, half), 1 - half);
    return `${(((c - half) * zoom) / (zoom - 1)) * 100}%`;
  };
  return { backgroundSize: `${zoom * 100}% ${zoom * 100}%`, backgroundPosition: `${pct(x)} ${pct(yDown)}` };
}
