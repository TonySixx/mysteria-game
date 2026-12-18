import { log } from '../core/log';
import type { SoundDef } from './types';

/**
 * Sound manifest. Every `src/audio/packs/*.ts` exports `sounds: SoundDef[]` and is picked up
 * automatically, so WP-AUDIO and effect authors add packs instead of editing a shared list.
 */
const defs = new Map<string, SoundDef>();

export function registerSounds(list: readonly SoundDef[]): void {
  for (const def of list) {
    if (defs.has(def.id)) log.warn('audio', `sound "${def.id}" registered twice`);
    defs.set(def.id, def);
  }
}

export function getSound(id: string): SoundDef | undefined {
  return defs.get(id);
}

export function listSounds(): SoundDef[] {
  return [...defs.values()];
}

const packs = import.meta.glob<{ sounds: SoundDef[] }>(['./packs/*.ts', '!./packs/*.test.ts'], { eager: true });
for (const [path, mod] of Object.entries(packs)) {
  if (Array.isArray(mod.sounds)) registerSounds(mod.sounds);
  else log.warn('audio', `${path} does not export "sounds"`);
}
