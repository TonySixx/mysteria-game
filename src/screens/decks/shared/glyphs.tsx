/**
 * Glyphs the kit's icon set does not have yet (pencil, trash, filter, grid). Same 24-unit grid
 * and stroke as `ui/components/Icon`, drawn in `currentColor` (the kit's IconButton paints its
 * glyph slot gold).
 */
const paths = {
  pencil: ['M4 20l1-4.5L15.5 5a2.1 2.1 0 013 3L8 18.5 4 20z', 'M13.5 7l3 3'],
  trash: ['M4.5 7h15', 'M9.5 7V4.8h5V7', 'M6.5 7l1 12.5h9l1-12.5', 'M10 11v5.5M14 11v5.5'],
  filter: ['M4 5h16l-6.2 7.4v5.2L10.2 20v-7.6L4 5z'],
  deck: ['M7 4.5h10.5v15H7z', 'M4.5 7v12.5', 'M10 9h5M10 12h5'],
} as const;

export type GlyphName = keyof typeof paths;

export function Glyph({ name, size = '1em', className }: { name: GlyphName; size?: string | number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      {paths[name].map((d) => (
        <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
