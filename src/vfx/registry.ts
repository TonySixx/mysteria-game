import { log } from '../core/log';
import type { EffectDescriptor, EffectId, EffectLayer, EffectTiming } from './types';

/**
 * Registry of effect descriptors. Effect files live in `src/vfx/effects/*.ts` and are picked up
 * automatically (each exports `effects: EffectDescriptor[]`), so VFX artists add files instead
 * of editing a shared list. Pure data: safe to import from the director.
 */
const registry = new Map<EffectId, EffectDescriptor>();

/** Most layers one effect may have (the runtime tracks fired layers in a fixed table). */
/**
 * Flash readability limits (world units / seconds). Light (additive) flashes stay tight; inked
 * comic shapes (starburst, rays, cross) carry scale: up to 2.2 token radii, and above the light
 * limit only briefly and on a single target. The runtime clamps to these too.
 */
export const FLASH_LIMITS = {
  lightRadius: 1.2,
  inkedRadius: 1.76,
  bigInkedDuration: 0.25,
} as const;

export const MAX_LAYERS = 64;

/**
 * Registers effects and validates them against everything registered so far (all builds: the
 * checks are cheap and also guard the runtime's safety limits). Problems are logged, never thrown.
 */
export function registerEffects(effects: readonly EffectDescriptor[], validate = true): void {
  for (const effect of effects) {
    if (registry.has(effect.id)) log.warn('vfx', `effect "${effect.id}" registered twice; the later one wins`);
    registry.set(effect.id, effect);
  }
  if (validate) for (const issue of registryIssues(effects)) log.warn('vfx', issue);
}

/** Problems of `effects` (default: every registered effect) against the whole registry. */
export function registryIssues(effects: readonly EffectDescriptor[] = [...registry.values()]): string[] {
  const known = new Set(registry.keys());
  const out: string[] = [];
  for (const effect of effects) {
    for (const issue of validateEffect(effect, known)) out.push(`${effect.id}: ${issue}`);
    const cycle = findCycle(effect.id);
    if (cycle) out.push(`${effect.id}: composition cycle ${cycle.join(' → ')} (the runtime stops it at depth 4)`);
  }
  return out;
}

/** Effects an effect plays by composition (`effect` layers, projectile impacts). */
function childrenOf(effect: EffectDescriptor): string[] {
  const out: string[] = [];
  for (const layer of effect.layers) {
    if (layer.kind === 'effect') out.push(layer.effect);
    else if (layer.kind === 'projectile' && layer.impact) out.push(layer.impact);
  }
  return out;
}

/** A composition path that leads back to `id` (A → B → A), or null. */
export function findCycle(id: EffectId): EffectId[] | null {
  const path: EffectId[] = [];
  const visit = (current: EffectId): boolean => {
    path.push(current);
    const effect = registry.get(current);
    if (effect) {
      for (const child of childrenOf(effect)) {
        if (child === id) {
          path.push(child);
          return true;
        }
        if (!path.includes(child) && visit(child)) return true;
      }
    }
    path.pop();
    return false;
  };
  return visit(id) ? path : null;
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
  return timingOf(effect);
}

/** Timing the director uses: looping effects count their first period only. */
export function timingOf(effect: EffectDescriptor): EffectTiming {
  const duration = effect.loop ? Math.min(effect.duration, effect.loop.period) : effect.duration;
  return { impactAt: effect.impactAt, duration, hold: effect.hold ?? effect.impactAt + 0.25 };
}

/** Latest moment any layer of the effect still starts something (for validation). */
function layerEnd(layer: EffectLayer): number {
  switch (layer.kind) {
    case 'projectile':
      return layer.at + layer.travel;
    case 'castCircle':
    case 'beam':
    case 'column':
    case 'godRays':
    case 'ribbon':
    case 'light':
      return layer.at + layer.duration;
    case 'burst':
      return layer.at + (layer.emitFor ?? 0);
    default:
      return layer.at;
  }
}

/**
 * Authoring checks (pure): returns human-readable problems, empty when the descriptor is
 * sound. Run for every registered effect in development and in `registry.test.ts`.
 * `known` lets composition layers (`kind: 'effect'`, `projectile.impact`) be checked.
 */
export function validateEffect(effect: EffectDescriptor, known?: ReadonlySet<EffectId>): string[] {
  const issues: string[] = [];
  if (!/^[a-z][A-Za-z0-9]*(\.[a-zA-Z0-9]+)+$/.test(effect.id)) issues.push('id must be dotted lower camel, e.g. "spell.fireball"');
  if (!(effect.impactAt >= 0)) issues.push('impactAt must be ≥ 0');
  if (!(effect.duration > 0)) issues.push('duration must be > 0');
  if (effect.impactAt > effect.duration) issues.push(`impactAt ${effect.impactAt} is after duration ${effect.duration}`);
  if (effect.hold !== undefined && (effect.hold < 0 || effect.hold > effect.duration)) issues.push(`hold ${effect.hold} must be within 0…duration`);
  if (effect.loop && !(effect.loop.period > 0)) issues.push('loop.period must be > 0');
  if (effect.layers.length === 0) issues.push('has no layers');
  if (effect.layers.length > MAX_LAYERS) issues.push(`has ${effect.layers.length} layers; the runtime plays the first ${MAX_LAYERS}`);
  effect.layers.forEach((layer, i) => {
    const where = `layer ${i} (${layer.kind})`;
    if (!(layer.at >= 0)) issues.push(`${where}: at must be ≥ 0`);
    const end = layerEnd(layer);
    if (end > effect.duration + 1e-6) issues.push(`${where}: ends at ${end.toFixed(2)} s, after the effect duration ${effect.duration}`);
    if (layer.stagger !== undefined && layer.stagger < 0) issues.push(`${where}: stagger must be ≥ 0`);
    switch (layer.kind) {
      case 'projectile':
        if (!(layer.travel > 0)) issues.push(`${where}: travel must be > 0`);
        if (layer.impact === effect.id) issues.push(`${where}: a projectile cannot land as its own effect`);
        else if (layer.impact && known && !known.has(layer.impact)) issues.push(`${where}: unknown impact effect "${layer.impact}"`);
        break;
      case 'burst':
        if (!(layer.count > 0)) issues.push(`${where}: count must be > 0`);
        if (layer.count > 400) issues.push(`${where}: count ${layer.count} is over the per-layer cap of 400`);
        break;
      case 'flash': {
        const inked = layer.style === undefined || layer.style === 'starburst' || layer.style === 'cross' || layer.style === 'rays';
        const max = inked ? FLASH_LIMITS.inkedRadius : FLASH_LIMITS.lightRadius;
        const size = layer.size ?? 1;
        if (size > max) issues.push(`${where}: ${layer.style ?? 'starburst'} flash size ${size} is over the readability limit ${max} (clamped)`);
        else if (inked && size > FLASH_LIMITS.lightRadius && !(layer.duration !== undefined && layer.duration <= FLASH_LIMITS.bigInkedDuration))
          issues.push(`${where}: an inked flash above ${FLASH_LIMITS.lightRadius} must set duration ≤ ${FLASH_LIMITS.bigInkedDuration} s (clamped)`);
        break;
      }
      case 'shockwave':
        if (!(layer.radius > 0)) issues.push(`${where}: radius must be > 0`);
        break;
      case 'decal':
        if (!(layer.fadeAfter >= 0)) issues.push(`${where}: fadeAfter must be ≥ 0`);
        break;
      case 'hitStop':
        if (layer.ms > 200) issues.push(`${where}: hit-stop over 200 ms feels like a freeze`);
        break;
      case 'effect':
        if (layer.effect === effect.id) issues.push(`${where}: an effect cannot include itself`);
        else if (known && !known.has(layer.effect)) issues.push(`${where}: unknown effect "${layer.effect}"`);
        break;
      default:
        break;
    }
  });
  return issues;
}

// Auto-discovery of effect modules (eager: they are tiny data files).
const modules = import.meta.glob<{ effects: EffectDescriptor[] }>(['./effects/*.ts', '!./effects/*.test.ts'], { eager: true });
for (const [path, mod] of Object.entries(modules)) {
  if (Array.isArray(mod.effects)) registerEffects(mod.effects, false);
  else log.warn('vfx', `${path} does not export "effects"`);
}
// Validated once all files are in (they may reference each other).
for (const issue of registryIssues()) log.warn('vfx', issue);
