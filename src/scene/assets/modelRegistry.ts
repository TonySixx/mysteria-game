/**
 * GLB model registry. Each asset package (WP-ASSET-*) owns one `sets/<set>.ts` file that maps
 * model ids (`battlefield.env.lod0`, `pieces.token`, `cardback.void-rune`, …) to bundled GLB
 * URLs; the files are discovered automatically, so packages never edit a shared list.
 * Models are loaded with `useModel(id)`: no Draco, no meshopt (no decoders, ARCHITECTURE §9).
 */
import { log } from '../../core/log';

export interface ModelDef {
  id: string;
  url: string;
  /** Load during the match loading screen instead of on first use. */
  preload?: boolean;
  /** Rough GPU cost for budgets (triangles). */
  triangles?: number;
}

const models = new Map<string, ModelDef>();

export function registerModels(list: readonly ModelDef[]): void {
  for (const def of list) {
    if (models.has(def.id)) log.warn('models', `model "${def.id}" registered twice`);
    models.set(def.id, def);
  }
}

export function getModel(id: string): ModelDef | undefined {
  return models.get(id);
}

export function listModels(): ModelDef[] {
  return [...models.values()];
}

const sets = import.meta.glob<{ models: ModelDef[] }>(['./sets/*.ts', '!./sets/*.test.ts'], { eager: true });
for (const [path, mod] of Object.entries(sets)) {
  if (Array.isArray(mod.models)) registerModels(mod.models);
  else log.warn('models', `${path} does not export "models"`);
}
