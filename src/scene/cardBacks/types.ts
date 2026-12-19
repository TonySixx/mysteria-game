/**
 * Card-back definitions (ARCHITECTURE.md §2.2 registry, §10.5). Pure data: no three.js, no React,
 * so menus can import the registry and the 2D preview without pulling the 3D chunk.
 *
 * Every design is one painted albedo plus (for the animated ones) one packed mask texture:
 *   R = glow     (sigil, gems, painted light that pulses)
 *   G = channels (energy lines / flame tongues the flow runs along)
 *   B = window   (the deep field behind the ornament: parallax nebula / fire / stars)
 *   A = gilding  (metal that catches the foil sheen and the specular glint)
 * The shader (`CardBackMaterial`) turns features on by rarity: common = static paint,
 * rare = animated glow pulse / wave / sweep, epic = energy flow + parallax depth + drifting motes,
 * legendary = everything plus holographic foil, a living field, a glowing rim and an aura.
 */

export type CardBackRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** Slugs of the nine designs: identical to `public.card_backs.slug` (server migration a30). */
export type CardBackSlug =
  | 'sanctum-seal'
  | 'moonstone-ward'
  | 'frostglass-lattice'
  | 'ember-sigil'
  | 'ley-line-conduit'
  | 'astral-astrolabe'
  | 'amethyst-eclipse'
  | 'phoenix-pyre'
  | 'crown-of-the-sanctum';

/** How a back is obtained (`public.card_backs.unlock_type`). Display text comes from the server. */
export type CardBackUnlock = 'default' | 'gold' | 'challenge' | 'pack_drop' | 'milestone';

/** Texture variants: long edge in px (732×1024 and 366×512, card aspect 5:7). */
export type CardBackTextureSize = 512 | 1024;

export type Vec2 = readonly [number, number];
/** CSS-style hex colour, `#RRGGBB`. */
export type Hex = `#${string}`;

export interface CardBackTextures {
  /** Painted design, sRGB. */
  albedo: Readonly<Record<CardBackTextureSize, string>>;
  /**
   * Packed linear masks at 366×512 (R glow, G channels, B window, A gilding), shared by both
   * albedo sizes (masks are soft). Absent on static designs.
   */
  mask?: string;
}

/** Breathing glow of the R mask (rare and up). */
export interface PulseLook {
  /** Cycles per second. */
  speed: number;
  /** 0..1 share of the glow that breathes. */
  amount: number;
  /** 0..1 share that twinkles out of phase across the card (stars); 0 = in unison. */
  twinkle?: number;
}

/** A bright wave that travels along the G channels (rare: discrete pulses). */
export interface WaveLook {
  color: Hex;
  /** Waves per second. */
  speed: number;
  /** Spacing between waves in card heights. */
  spacing: number;
  /** 'in' = towards `center`, 'out' = away from it. */
  direction: 'in' | 'out';
  strength: number;
}

/** A light that circles a ring band around `center`, lighting its gilding (astrolabe). */
export interface SweepLook {
  color: Hex;
  /** Inner and outer radius of the band in card widths. */
  inner: number;
  outer: number;
  /** Radians per second (positive = counter-clockwise). */
  speed: number;
  strength: number;
}

/** Continuous energy streaming through the G channels (epic and up). */
export interface FlowLook {
  color: Hex;
  color2: Hex;
  /** 'radial' streams away from `center`, 'rise' streams up the card. */
  mode: 'radial' | 'rise';
  speed: number;
  /** Streak density. */
  scale: number;
  strength: number;
}

/** Animated deep layer seen through the B window, drawn with parallax depth. */
export interface FieldLook {
  mode: 'nebula' | 'flame';
  /** Dark, mid and bright colour of the ramp. */
  colors: readonly [Hex, Hex, Hex];
  /** Parallax depth in card widths (how far "behind" the ornament the field lies). */
  depth: number;
  speed: number;
  /** Feature size (bigger = larger clouds). */
  scale: number;
  /** 0..1 how much the living field replaces the painted one inside the window. */
  strength: number;
  /** Twinkling stars in the field (0 = none). */
  stars: number;
}

/** Drifting light motes, two parallax layers (epic and up). */
export interface MotesLook {
  color: Hex;
  /** Motes per card width (roughly). */
  density: number;
  /** Card widths per second. */
  speed: number;
  /** Drift direction in UV space (normalised in the shader). */
  direction: Vec2;
  /** Mote radius in cells (0..0.5). */
  size: number;
  /** 'window' = only in the deep window (behind ornament), 'all' = over everything. */
  where: 'window' | 'all';
}

/** View-angle holographic sheen on the gilding (legendary). */
export interface FoilLook {
  strength: number;
  /** Share of the sheen that also crosses the non-metal parts. */
  spill: number;
}

export interface RimLook {
  color: Hex;
  strength: number;
}

/** Glow + sparkles around the card outline (legendary add-on mesh, `<CardBackAura>`). */
export interface AuraLook {
  color: Hex;
  color2: Hex;
  strength: number;
}

export interface CardBackLook {
  /** Emissive colour of the R mask. */
  glow: Hex;
  /** Glow level shown when the design is static (low tier, reduced motion, previews). */
  glowLevel: number;
  /**
   * Brightest channel of the finished colour rolls off toward this (default 4). Lower it for a
   * saturated glow that must keep its hue at the pulse peak (≈ 1.5–2).
   */
  cap?: number;
  /** Centre of the main sigil in UV (0..1, v up); radial effects use it. */
  center: Vec2;
  /** Specular glint strength on the gilding (A mask) driven by the view angle (0 = none). */
  glint: number;
  pulse?: PulseLook;
  wave?: WaveLook;
  sweep?: SweepLook;
  flow?: FlowLook;
  field?: FieldLook;
  motes?: MotesLook;
  foil?: FoilLook;
  rim?: RimLook;
  aura?: AuraLook;
}

export interface CardBackDef {
  slug: CardBackSlug;
  /** `public.card_backs.id`. */
  id: number;
  name: string;
  rarity: CardBackRarity;
  unlock: CardBackUnlock;
  sortOrder: number;
  /** True when anything moves over time (rare and up). */
  animated: boolean;
  textures: CardBackTextures;
  look: CardBackLook;
  /** Colours for the DOM preview (glow, sheen). */
  preview: { accent: Hex; glow: Hex };
  /** Optional 3D add-on model id (none of the nine needs one: backs must stack flat). */
  model?: string;
}
