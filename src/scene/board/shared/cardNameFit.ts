/**
 * Card names on the ribbon of the showcase hand card: one line, shrunk to fit, an ellipsis only
 * past the floor (pure; CardName.tsx renders it).
 */
/** Ribbon of the showcase hand card (pieces.card.hand.*): usable width and the name's size (model units). */
export const RIBBON_WIDTH = 1.12;
export const FONT_SIZE = 0.12;
/** Smallest shrink before the name is cut with an ellipsis instead. */
export const FLOOR = 0.62;
/** Longest name that still fits at the floor (Nunito body: about 0.55 em per character). */
const MAX_CHARS = Math.floor(RIBBON_WIDTH / FLOOR / (FONT_SIZE * 0.55));

/** One line: names longer than fits even at the floor get an ellipsis. */
export function ribbonText(name: string): string {
  return name.length > MAX_CHARS ? `${name.slice(0, MAX_CHARS - 1).trimEnd()}\u2026` : name;
}

/** Shrink factor that fits a laid-out line of `width` on the ribbon (1 = fits as is). */
export function ribbonScale(width: number): number {
  return width > RIBBON_WIDTH ? Math.max(FLOOR, RIBBON_WIDTH / width) : 1;
}
