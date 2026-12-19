/**
 * Material SLOTS: the contract between Blender (WP-ASSET-*) and the runtime look (WP-RENDER).
 *
 * A GLB names each material after one of the slots below. At load time the runtime replaces the
 * glTF material with the slot's stylised material (`materialForSlot`, `applySlotMaterials`); the
 * Blender material only contributes what the slot's `map` rule says (texture, base colour) and
 * its glTF `extras` knobs. Full runtime description with screenshots: `README.md` next to this
 * file and the material gallery in the dev playground.
 *
 * Rules for this file (read by `npm run assets:check`):
 * - Every slot name is spelled out as a plain string literal (no computed names).
 * - Blender's duplicate suffix (`M_Stone.001`) is ignored: the runtime strips `.NNN`.
 * - Unknown names render as `M_Toon` with a console warning; the asset check rejects them.
 *
 * Pure data (no three.js) so tools and tests can import it.
 */

/** How the Blender base colour / base texture is used by a slot. */
export type SlotMapMode =
  /** Texture (× base colour factor) IS the albedo; without a texture the palette colour is used. */
  | 'albedo'
  /** Palette colour is the albedo; a texture multiplies it (author it greyscale: engraving, grain). */
  | 'detail'
  /** Blender colour and texture are ignored (the look is fully procedural). */
  | 'ignored';

export type SlotFamily =
  | 'surface' // toon-ramp lit solid
  | 'metal' // toon ramp + hard specular streak
  | 'gem' // faceted gem: flat ramp, emissive core, own-colour fresnel
  | 'crystal' // fake refraction gradient, fresnel, emissive core, glow
  | 'emissive' // glowing accent with animated pulse mask
  | 'ley' // flowing ley-line energy along UV0.u
  | 'glass' // translucent fresnel glass
  | 'holo' // holographic sheen
  | 'glow' // additive light card
  | 'shadow' // blob shadow decal
  | 'unlit' // painted, ignores lighting
  | 'art' // card illustration window (unlit, masked)
  | 'cardBack'; // back face of a card (real material comes from src/scene/cardBacks)

export interface SlotSpec {
  family: SlotFamily;
  map: SlotMapMode;
  /** Inverted-hull outline colour when the asset ships a `__outline` hull for this part. */
  outline: string;
  /** Owner (side) colour rim when the object belongs to a player (tokens, heroes, cards). */
  ownerRim: boolean;
  /** One line for artists: what the slot looks like at runtime. */
  look: string;
}

/** Colour variants of the `M_Emissive_` and `M_Crystal_` families. */
export const SLOT_COLORS = ['Teal', 'Magenta', 'Violet', 'Cyan', 'Blue', 'Gold', 'Amber', 'Ruby', 'Green', 'White', 'Self', 'Opponent'] as const;
export type SlotColor = (typeof SLOT_COLORS)[number];

/** Prefixes of the colour families (the asset check accepts `<prefix><SlotColor>`). */
export const EMISSIVE_PREFIX = 'M_Emissive_';
export const CRYSTAL_PREFIX = 'M_Crystal_';

/** Every valid slot name, spelled out. */
export const SLOT_NAMES = [
  // Surfaces
  'M_Stone',
  'M_Rock',
  'M_Enamel',
  'M_Parchment',
  'M_Leather',
  'M_Cloth',
  'M_Foliage',
  'M_Toon',
  'M_Unlit',
  // Metals
  'M_Frame',
  'M_Gold',
  'M_Silver',
  'M_Metal',
  // Gems
  'M_Gem_Attack',
  'M_Gem_Health',
  'M_Gem_Mana',
  'M_Gem_Rarity',
  // Crystals
  'M_Crystal_Teal',
  'M_Crystal_Magenta',
  'M_Crystal_Violet',
  'M_Crystal_Cyan',
  'M_Crystal_Blue',
  'M_Crystal_Gold',
  'M_Crystal_Amber',
  'M_Crystal_Ruby',
  'M_Crystal_Green',
  'M_Crystal_White',
  'M_Crystal_Self',
  'M_Crystal_Opponent',
  // Emissive accents (runes, inlays, sigils)
  'M_Emissive_Teal',
  'M_Emissive_Magenta',
  'M_Emissive_Violet',
  'M_Emissive_Cyan',
  'M_Emissive_Blue',
  'M_Emissive_Gold',
  'M_Emissive_Amber',
  'M_Emissive_Ruby',
  'M_Emissive_Green',
  'M_Emissive_White',
  'M_Emissive_Self',
  'M_Emissive_Opponent',
  // Magic surfaces
  'M_Ley_Self',
  'M_Ley_Opponent',
  'M_Glass',
  'M_Holo',
  'M_Glow',
  'M_Shadow',
  // Card parts
  'M_Art',
  'M_CardBack',
] as const;

export type SlotName = (typeof SLOT_NAMES)[number];

const OUTLINE = {
  gold: '#3E2412',
  silver: '#2C3350',
  stone: '#1A1240',
  teal: '#0B4F5A',
  magenta: '#4E0F47',
  ruby: '#33040C',
  amber: '#4A2004',
  cyan: '#0A3A5C',
  violet: '#2A0F5A',
  default: '#1A1240',
} as const;

const COLOR_OUTLINE: Record<SlotColor, string> = {
  Teal: OUTLINE.teal,
  Magenta: OUTLINE.magenta,
  Violet: OUTLINE.violet,
  Cyan: OUTLINE.cyan,
  Blue: OUTLINE.cyan,
  Gold: OUTLINE.gold,
  Amber: OUTLINE.amber,
  Ruby: OUTLINE.ruby,
  Green: '#0E4A26',
  White: OUTLINE.stone,
  Self: OUTLINE.teal,
  Opponent: OUTLINE.magenta,
};

const BASE_SPECS: Record<Exclude<SlotName, `M_Emissive_${SlotColor}` | `M_Crystal_${SlotColor}`>, SlotSpec> = {
  M_Stone: { family: 'surface', map: 'albedo', outline: OUTLINE.stone, ownerRim: false, look: 'Pale moonstone (Dusk Slate shadow → Moonstone lit). Board slabs, plinths, pillars, dais.' },
  M_Rock: { family: 'surface', map: 'albedo', outline: OUTLINE.stone, ownerRim: false, look: 'Dark violet-grey rock. Island underside, cliffs, rubble, distant shards.' },
  M_Enamel: { family: 'surface', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Deep indigo glazed enamel with a soft sheen. Inlay beds, panels, button wells.' },
  M_Parchment: { family: 'surface', map: 'albedo', outline: OUTLINE.gold, ownerRim: false, look: 'Warm cream. Name ribbons, scrolls, text plates.' },
  M_Leather: { family: 'surface', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Dark steel-blue leather. Card pack tome, straps.' },
  M_Cloth: { family: 'surface', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Toon cloth in the Blender base colour/texture. Banners, drapes. Double-sided.' },
  M_Foliage: { family: 'surface', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Toon leaves/vines in the Blender colour; texture alpha cuts out (alpha test 0.5). Double-sided.' },
  M_Toon: { family: 'surface', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Generic toon in the Blender base colour/texture. Anything not covered by another slot.' },
  M_Unlit: { family: 'unlit', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Blender colour/texture shown as painted, no lighting. Sky panoramas, fully baked surfaces.' },
  M_Frame: { family: 'metal', map: 'detail', outline: OUTLINE.gold, ownerRim: true, look: 'Gilded frame of tokens, cards, hero medallions. Gold for every rarity (the rarity gem shows rarity); `frameByRarity` recolours it (silver, sapphire, amethyst, sun gold); owner rim.' },
  M_Gold: { family: 'metal', map: 'detail', outline: OUTLINE.gold, ownerRim: false, look: 'Gilded gold (Old Bronze → Gilded Gold → Halo Gold) with a hard highlight. Trims and inlays not tied to rarity.' },
  M_Silver: { family: 'metal', map: 'detail', outline: OUTLINE.silver, ownerRim: false, look: 'Bright cool silver with a hard highlight. Silver trims, common-tier accents.' },
  M_Metal: { family: 'metal', map: 'detail', outline: OUTLINE.silver, ownerRim: false, look: 'Dark blued steel/iron with a soft highlight. Clasps, corners, hinges, weapons.' },
  M_Gem_Attack: { family: 'gem', map: 'ignored', outline: OUTLINE.amber, ownerRim: false, look: 'Faceted Ember Amber gem: two-tone facets, white specular dot. Attack value.' },
  M_Gem_Health: { family: 'gem', map: 'ignored', outline: OUTLINE.ruby, ownerRim: false, look: 'Faceted Heart Ruby gem: two-tone facets, white specular dot. Health value.' },
  M_Gem_Mana: { family: 'gem', map: 'ignored', outline: OUTLINE.cyan, ownerRim: false, look: 'Faceted Mana Cyan gem with a glowing core. Mana cost / crystals.' },
  M_Gem_Rarity: { family: 'gem', map: 'ignored', outline: OUTLINE.default, ownerRim: false, look: 'Small faceted gem recoloured by rarity at runtime.' },
  M_Ley_Self: { family: 'ley', map: 'ignored', outline: OUTLINE.teal, ownerRim: false, look: 'Ley-line groove energy in the own-side colour, flowing along UV0.u (u = 0 at the source).' },
  M_Ley_Opponent: { family: 'ley', map: 'ignored', outline: OUTLINE.magenta, ownerRim: false, look: 'Ley-line groove energy in the opponent colour, flowing along UV0.u.' },
  M_Glass: { family: 'glass', map: 'ignored', outline: OUTLINE.default, ownerRim: false, look: 'Translucent glass with a bright fresnel edge in the Blender base colour. Domes, bubbles, ice.' },
  M_Holo: { family: 'holo', map: 'detail', outline: OUTLINE.gold, ownerRim: false, look: 'Holographic foil: iridescent bands sweeping with view angle and time. Legendary accents.' },
  M_Glow: { family: 'glow', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Additive light card in the Blender colour × texture (alpha = shape). Halos, light shafts.' },
  M_Shadow: { family: 'shadow', map: 'albedo', outline: OUTLINE.default, ownerRim: false, look: 'Soft blob shadow: texture alpha (or a radial falloff) darkens toward Void Indigo.' },
  M_Art: { family: 'art', map: 'ignored', outline: OUTLINE.default, ownerRim: false, look: 'Card illustration, unlit and never tone-mapped. UV0 maps the window to 0..1.' },
  M_CardBack: { family: 'cardBack', map: 'albedo', outline: OUTLINE.gold, ownerRim: false, look: 'Back face of a card. Runtime material comes from src/scene/cardBacks (useCardBackMaterial); placeholder until assigned.' },
};

/** Palette colour of each colour variant (style bible §1.1). `Self`/`Opponent` follow the side palette. */
export const SLOT_COLOR_HEX: Record<SlotColor, string> = {
  Teal: '#2EE6D6',
  Magenta: '#E83FCB',
  Violet: '#A64DFF',
  Cyan: '#57D4FF',
  Blue: '#3D8BFF',
  Gold: '#FFC93C',
  Amber: '#FFAA2B',
  Ruby: '#E2324E',
  Green: '#6CF79A',
  White: '#F3F0FF',
  Self: '#2EE6D6',
  Opponent: '#E83FCB',
};

function colorSpecs(prefix: string, family: SlotFamily, look: (color: SlotColor) => string): Record<string, SlotSpec> {
  const out: Record<string, SlotSpec> = {};
  for (const color of SLOT_COLORS) {
    out[`${prefix}${color}`] = { family, map: family === 'crystal' ? 'ignored' : 'albedo', outline: COLOR_OUTLINE[color], ownerRim: false, look: look(color) };
  }
  return out;
}

export const SLOT_SPECS: Readonly<Record<SlotName, SlotSpec>> = {
  ...BASE_SPECS,
  ...(colorSpecs(CRYSTAL_PREFIX, 'crystal', (c) => `Faceted ${c.toLowerCase()} crystal: fake inner refraction, bright fresnel edge, emissive core, glow.`) as Record<
    `M_Crystal_${SlotColor}`,
    SlotSpec
  >),
  ...(colorSpecs(EMISSIVE_PREFIX, 'emissive', (c) => `Glowing ${c.toLowerCase()} accent with a slow pulse; COLOR_1 (or the texture) masks where it glows.`) as Record<
    `M_Emissive_${SlotColor}`,
    SlotSpec
  >),
};

const SLOT_SET: ReadonlySet<string> = new Set(SLOT_NAMES);

/** `M_Stone.001` → `M_Stone`. */
export function normalizeSlotName(materialName: string): string {
  return materialName.replace(/\.\d+$/, '').trim();
}

export function isSlotName(name: string): name is SlotName {
  return SLOT_SET.has(name);
}

/** Resolves a glTF material name to a slot, or null when it is not a valid slot. */
export function slotOf(materialName: string | null | undefined): SlotName | null {
  if (!materialName) return null;
  const name = normalizeSlotName(materialName);
  return isSlotName(name) ? name : null;
}

/** Colour of a `M_Emissive_*` / `M_Crystal_*` slot, or null for other slots. */
export function slotColor(slot: SlotName): SlotColor | null {
  for (const prefix of [EMISSIVE_PREFIX, CRYSTAL_PREFIX]) {
    if (slot.startsWith(prefix)) return slot.slice(prefix.length) as SlotColor;
  }
  return null;
}

/**
 * glTF material `extras` knobs every slot understands (Blender: Custom Properties on the
 * material). All optional; anything else is ignored.
 */
export interface SlotExtras {
  /** Emissive / glow / ley / crystal brightness multiplier (1 = palette default, clamped to 4). */
  intensity?: number;
  /** Pulse depth 0..1 for emissive slots (default 0.35; 0 = steady). */
  pulse?: number;
  /** Pulse / flow speed multiplier (default 1). */
  speed?: number;
  /** Highlight size 0..1 for metals (default per slot). */
  shine?: number;
}
