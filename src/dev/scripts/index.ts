import type { MatchScript } from './scriptBuilder';

/**
 * Every `src/dev/scripts/*.ts` that exports `script` (or `scripts`) shows up in the playground's picker.
 * Add a file to add a scenario (no shared list to edit).
 */
const modules = import.meta.glob<{ script?: MatchScript; scripts?: readonly MatchScript[] }>(['./*.ts', '!./index.ts', '!./scriptBuilder.ts', '!./*.test.ts'], {
  eager: true,
});

/** A file exports `script` (one scenario) or `scripts` (a family, e.g. every game-over reason). */
export const SCRIPTS: readonly MatchScript[] = Object.values(modules)
  .flatMap((mod) => [...(mod.script ? [mod.script] : []), ...(mod.scripts ?? [])])
  .sort((a, b) => a.title.localeCompare(b.title));

export function findScript(id: string | null | undefined): MatchScript | undefined {
  return SCRIPTS.find((script) => script.id === id) ?? SCRIPTS[0];
}
