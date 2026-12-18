/**
 * Design tokens of the "Arcane Sanctum" style bible (remake-design/references/C/notes.md).
 * The single source for colours, type and spacing: CSS reads them as custom properties
 * (`applyTokens()` at boot), TS/three.js imports them directly. WP-UI owns and extends this file.
 */
export const COLORS = {
  voidIndigo: '#120F2E',
  deepViolet: '#24184F',
  astralViolet: '#4A2F8F',
  moonstone: '#AEB6D6',
  duskSlate: '#5A6192',
  /** Own side. */
  arcaneTeal: '#2EE6D6',
  tideTeal: '#0E8C99',
  /** Opponent side. */
  hexMagenta: '#E83FCB',
  plum: '#8A1E7A',
  gildedGold: '#F2C14E',
  oldBronze: '#9C6A24',
  haloGold: '#FFE9A8',
  manaCyan: '#57D4FF',
  /** Attack. */
  emberAmber: '#FFAA2B',
  /** Health / damage. */
  heartRuby: '#E2324E',
  /** Heal. */
  lifeGreen: '#6CF79A',
  textOutline: '#1A1240',
  white: '#FFFFFF',
} as const;

export const RARITY_COLORS = {
  common: '#C9D3E6',
  uncommon: '#C9D3E6',
  rare: '#3D8BFF',
  epic: '#A64DFF',
  legendary: '#FFC93C',
} as const;

/** Colour-blind safe alternatives (owner colours and valid/invalid highlights). */
export const COLOR_BLIND = {
  self: '#3D8BFF',
  opponent: '#FFAA2B',
  valid: '#FFFFFF',
  invalid: '#FFAA2B',
} as const;

export const FONT_FAMILIES = {
  display: "'Cinzel Decorative', 'Cinzel', Georgia, serif",
  numbers: "'Lilita One', 'Arial Black', system-ui, sans-serif",
  body: "'Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif",
} as const;

export const RADII = { sm: '6px', md: '12px', lg: '20px', pill: '999px' } as const;
export const SPACE = { xs: '4px', sm: '8px', md: '16px', lg: '24px', xl: '40px' } as const;

/** Stacking order of the DOM layer above the canvas. */
export const Z = { canvas: 0, hud: 10, overlay: 20, modal: 30, toast: 40, debug: 50 } as const;

/** Minimum touch target (WCAG 2.5.8 / LEGAL-NOTES accessibility). */
export const TOUCH_TARGET_PX = 44;

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** Writes every token as a CSS custom property (`--color-void-indigo`, `--font-body`, …). */
export function applyTokens(root: HTMLElement = document.documentElement): void {
  const set = (prefix: string, values: Record<string, string | number>) => {
    for (const [key, value] of Object.entries(values)) root.style.setProperty(`--${prefix}-${kebab(key)}`, String(value));
  };
  set('color', COLORS);
  set('rarity', RARITY_COLORS);
  set('font', FONT_FAMILIES);
  set('radius', RADII);
  set('space', SPACE);
  set('z', Z);
}
