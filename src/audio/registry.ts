import { log } from '../core/log';
import { SOUND_PACK, type PackName, type SoundId } from './soundIds';
import type { SoundDef } from './types';

/**
 * Sound definitions, registered pack by pack. Each `src/audio/packs/<pack>.ts` exports
 * `sounds: SoundDef[]` and is its own lazily loaded chunk (the generated library packs carry
 * ~140 fingerprinted file URLs), so the app shell only ships this index and the pack it needs:
 * `ui` at start, `menu` in menus, `match` when a match loads, `store` for pack opening.
 */
const defs = new Map<string, SoundDef>();
const loaded = new Map<PackName, Promise<readonly SoundDef[]>>();
const packDefs = new Map<PackName, readonly SoundDef[]>();

const modules = import.meta.glob<{ sounds: SoundDef[] }>(['./packs/*.ts', '!./packs/*.test.ts']);

function packOfPath(path: string): PackName {
  return path.replace(/^.*\/([^/]+)\.ts$/, '$1') as PackName;
}

export const PACK_NAMES: readonly PackName[] = Object.keys(modules).map(packOfPath);

export function registerSounds(list: readonly SoundDef[]): void {
  for (const def of list) {
    if (defs.has(def.id) && defs.get(def.id) !== def) log.warn('audio', `sound "${def.id}" registered twice`);
    defs.set(def.id, def);
  }
}

/** Loads (once) and registers a pack. Resolves with its definitions; never rejects. */
export function loadPack(pack: PackName): Promise<readonly SoundDef[]> {
  const existing = loaded.get(pack);
  if (existing) return existing;
  const entry = Object.entries(modules).find(([path]) => packOfPath(path) === pack);
  if (!entry) {
    log.warnOnce('audio', `pack:${pack}`, `unknown sound pack "${pack}"`);
    return Promise.resolve([]);
  }
  const promise = entry[1]()
    .then((mod) => {
      const list = Array.isArray(mod.sounds) ? mod.sounds : [];
      registerSounds(list);
      packDefs.set(pack, list);
      return list;
    })
    .catch((error: unknown) => {
      // A failed chunk (offline, stale deploy) must not break the game: retry on the next request.
      loaded.delete(pack);
      log.warn('audio', `could not load sound pack "${pack}"`, error);
      return [] as readonly SoundDef[];
    });
  loaded.set(pack, promise);
  return promise;
}

export function isPackLoaded(pack: PackName): boolean {
  return packDefs.has(pack);
}

export function getSound(id: string): SoundDef | undefined {
  return defs.get(id);
}

/** Pack that defines `id` (from the generated index), if it is a known id. */
export function packOf(id: string): PackName | undefined {
  return (SOUND_PACK as Record<string, PackName | undefined>)[id];
}

export function isSoundId(id: string): id is SoundId {
  return packOf(id) !== undefined;
}

export function listSounds(): SoundDef[] {
  return [...defs.values()];
}

export function soundsOfPack(pack: PackName): readonly SoundDef[] {
  return packDefs.get(pack) ?? [];
}
