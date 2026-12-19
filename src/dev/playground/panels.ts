import type { DevPanel } from '../panels/types';

const modules = import.meta.glob<DevPanel | undefined>('../panels/*.tsx', { eager: true, import: 'default' });

/** Every panel of `src/dev/panels/*.tsx` (see `../panels/types.ts`), in side-column order. */
export const PANELS: readonly DevPanel[] = Object.values(modules)
  .filter((panel): panel is DevPanel => Boolean(panel && panel.id && panel.Component))
  .sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));

/** Panels requested by `panels=a,b` in the query string, plus the ones open by default. */
export function initiallyOpenPanels(search: string): Set<string> {
  const requested = new URLSearchParams(search).get('panels');
  const open = new Set(PANELS.filter((p) => p.defaultOpen).map((p) => p.id));
  requested
    ?.split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .forEach((id) => open.add(id));
  return open;
}
