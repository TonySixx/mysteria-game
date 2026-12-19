/**
 * Glyphs the kit's icon set does not have yet (requested from WP-UI as `fullscreen` /
 * `fullscreenExit`). Same 24×24 grid, chunky filled shapes, gold like the kit's `tone="gold"`.
 */
const GOLD_ID = 'menus-a-glyph-gold';

function GoldDefs() {
  return (
    <defs>
      <linearGradient id={GOLD_ID} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style={{ stopColor: 'var(--color-halo-gold)' }} />
        <stop offset="0.5" style={{ stopColor: 'var(--color-gilded-gold)' }} />
        <stop offset="1" style={{ stopColor: 'var(--color-old-bronze)' }} />
      </linearGradient>
    </defs>
  );
}

export function FullscreenGlyph({ exit = false }: { exit?: boolean }) {
  const corners = exit
    ? ['M9.5 2.5v7h-7V7h4.5V2.5Z', 'M14.5 2.5H17V7h4.5v2.5h-7Z', 'M2.5 14.5h7v7H7V17H2.5Z', 'M14.5 14.5h7V17H17v4.5h-2.5Z']
    : ['M2.5 2.5h7V5H5v4.5H2.5Z', 'M14.5 2.5h7v7H19V5h-4.5Z', 'M2.5 14.5H5V19h4.5v2.5h-7Z', 'M19 14.5h2.5v7h-7V19H19Z'];
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" focusable="false">
      <GoldDefs />
      {corners.map((d) => (
        <path key={d} d={d} fill={`url(#${GOLD_ID})`} />
      ))}
    </svg>
  );
}
