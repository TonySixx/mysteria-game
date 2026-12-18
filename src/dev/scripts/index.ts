import type { MatchScript } from './scriptBuilder';

/**
 * Every `src/dev/scripts/*.ts` that exports `script` shows up in the playground's picker.
 * Add a file to add a scenario (no shared list to edit).
 */
const modules = import.meta.glob<{ script?: MatchScript }>(['./*.ts', '!./index.ts', '!./scriptBuilder.ts', '!./*.test.ts'], {
  eager: true,
});

export const SCRIPTS: readonly MatchScript[] = Object.values(modules)
  .map((mod) => mod.script)
  .filter((script): script is MatchScript => script !== undefined)
  .sort((a, b) => a.title.localeCompare(b.title));

export function findScript(id: string | null | undefined): MatchScript | undefined {
  return SCRIPTS.find((script) => script.id === id) ?? SCRIPTS[0];
}
