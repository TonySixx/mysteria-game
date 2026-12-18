import { log } from '../core/log';
import type { EffectDescriptor, EffectId, EffectTiming } from './types';

/**
 * Registry of effect descriptors. Effect files live in `src/vfx/effects/*.ts` and are picked up
 * automatically (each exports `effects: EffectDescriptor[]`), so VFX artists add files instead
 * of editing a shared list. Pure data: safe to import from the director.
 */
const registry = new Map<EffectId, EffectDescriptor>();

export function registerEffects(effects: readonly EffectDescriptor[]): void {
  for (const effect of effects) {
    if (registry.has(effect.id)) log.warn('vfx', `effect "${effect.id}" registered twice; the later one wins`);
    registry.set(effect.id, effect);
  }
}

export function getEffect(id: EffectId): EffectDescriptor | undefined {
  return registry.get(id);
}

export function listEffects(): EffectDescriptor[] {
  return [...registry.values()];
}

export const FALLBACK_TIMING: EffectTiming = { impactAt: 0.35, duration: 0.8, hold: 0.6 };

export function effectTiming(id: EffectId | null | undefined): EffectTiming {
  const effect = id ? registry.get(id) : undefined;
  if (!effect) {
    if (id) log.warnOnce('vfx', id, `unknown effect "${id}", using fallback timing`);
    return FALLBACK_TIMING;
  }
  return { impactAt: effect.impactAt, duration: effect.duration, hold: effect.hold ?? effect.impactAt + 0.25 };
}

// Auto-discovery of effect modules (eager: they are tiny data files).
const modules = import.meta.glob<{ effects: EffectDescriptor[] }>(['./effects/*.ts', '!./effects/*.test.ts'], { eager: true });
for (const [path, mod] of Object.entries(modules)) {
  if (Array.isArray(mod.effects)) registerEffects(mod.effects);
  else log.warn('vfx', `${path} does not export "effects"`);
}
