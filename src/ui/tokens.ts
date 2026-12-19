/**
 * Design tokens of the "Arcane Sanctum" style bible (remake-design/references/C/notes.md).
 * The single source for colours, type, spacing, motion and layering: CSS reads them as custom
 * properties (`applyTokens()` at boot, `--color-void-indigo`, `--font-label`, …), TS/three.js
 * imports them directly. WP-UI owns this file; ask before adding tokens elsewhere.
 */
export const COLORS = {
  voidIndigo: '#120F2E',
  deepViolet: '#24184F',
  astralViolet: '#4A2F8F',
  moonstone: '#AEB6D6',
  duskSlate: '#5A6192',
  /** Own side, "ready", hover. */
  arcaneTeal: '#2EE6D6',
  tideTeal: '#0E8C99',
  /** Opponent side, threat. */
  hexMagenta: '#E83FCB',
  plum: '#8A1E7A',
  gildedGold: '#F2C14E',
  oldBronze: '#9C6A24',
  haloGold: '#FFE9A8',
  manaCyan: '#57D4FF',
  /** Attack. */
  emberAmber: '#FFAA2B',
  /** Health / damage / errors. */
  heartRuby: '#E2324E',
  /** Heal / success. */
  lifeGreen: '#6CF79A',
  textOutline: '#1A1240',
  white: '#FFFFFF',
  /** Body text on panels (≥ 7:1 on `panelFill`). */
  textBody: '#E4E7F5',
  /** Secondary text on panels (≥ 4.5:1 on `panelFill`). */
  textMuted: '#A9AECF',
  /** Indigo glass of panels (style bible: void indigo at ~85 %). */
  panelFill: 'rgba(18, 15, 46, 0.86)',
  panelFillSolid: '#16123A',
  /** Dark outlines of gold, teal and magenta shapes (style bible §1.4). */
  outlineGold: '#5B3A10',
  outlineTeal: '#0B4F5A',
  outlineMagenta: '#4E0F47',
} as const;

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export const RARITY_COLORS: Record<Rarity, string> = {
  common: '#C9D3E6',
  uncommon: '#C9D3E6',
  rare: '#3D8BFF',
  epic: '#A64DFF',
  legendary: '#FFC93C',
};

/** Short labels so rarity never relies on colour alone (colour-blind safe). */
export const RARITY_LABELS: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

/** Colour-blind safe alternatives (owner colours and valid/invalid highlights). */
export const COLOR_BLIND = {
  self: '#3D8BFF',
  opponent: '#FFAA2B',
  valid: '#FFFFFF',
  invalid: '#FFAA2B',
} as const;

/**
 * Type families (all SIL OFL, self-hosted under `src/assets/fonts/`, declared in `ui/fonts.css`):
 * - `title`: Cinzel — the inscription serif of "END TURN", "REVEAL ALL", the gold counter, headings.
 * - `label`: Ysabeau Office — the flared heavy sans of the menu buttons, tabs and banners.
 * - `numbers`: Lilita One — stats and damage numbers (Latin only, no Czech: digits/English only).
 * - `body`: Nunito — body text and every user-generated string (full Latin Extended).
 * `display` is kept as an alias of `title` for code written against the scaffold.
 */
export const FONT_FAMILIES = {
  title: "'Cinzel', 'Trajan Pro', Georgia, serif",
  display: "'Cinzel', 'Trajan Pro', Georgia, serif",
  label: "'Ysabeau Office', 'Nunito', 'Segoe UI', system-ui, sans-serif",
  numbers: "'Lilita One', 'Arial Black', system-ui, sans-serif",
  body: "'Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif",
} as const;

export const RADII = { sm: '6px', md: '12px', lg: '20px', pill: '999px' } as const;
export const SPACE = { xs: '4px', sm: '8px', md: '16px', lg: '24px', xl: '40px' } as const;

/**
 * Motion: springy but quick (style bible §1.5 — hover 1.04 with an overshoot, pressed −2 px).
 * Durations are multiplied by `--motion-scale` (0 with reduced motion) in CSS.
 */
export const MOTION = {
  fast: '120ms',
  base: '200ms',
  slow: '360ms',
  /** Overshooting ease for hover/press/pop-in. */
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
} as const;

/** Stacking order of the DOM layer above the canvas. */
export const Z = { canvas: 0, hud: 10, overlay: 20, modal: 30, toast: 40, debug: 50 } as const;

/** Minimum touch target (WCAG 2.5.8 / LEGAL-NOTES accessibility). */
export const TOUCH_TARGET_PX = 44;

/** Reference frame the UI was laid out against (menu.png scaled to 1920 × 1080). */
export const DESIGN_VIEWPORT = { width: 1920, height: 1080 } as const;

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
  set('cb', COLOR_BLIND);
  set('font', FONT_FAMILIES);
  set('radius', RADII);
  set('space', SPACE);
  set('motion', MOTION);
  set('z', Z);
  root.style.setProperty('--touch-target', `${TOUCH_TARGET_PX}px`);
}
