import type { EffectLayer } from '../types';

/**
 * Named effects implemented in code (`{ kind: 'custom', impl }` layers). Each implementation
 * expands into ordinary primitive layers (times relative to the custom layer's `at`), played
 * as a nested effect on the same anchors. Keeps the escape hatch data-shaped: a custom effect
 * can do nothing the runtime primitives cannot, it only bundles them under a name.
 *
 * Pure data (no three.js) like the rest of `vfx/`.
 */
export type CustomParams = Readonly<Record<string, number | string | boolean>>;
export type CustomImpl = (params: CustomParams) => readonly EffectLayer[];

const num = (params: CustomParams, key: string, fallback: number): number => {
  const v = params[key];
  return typeof v === 'number' ? v : fallback;
};

export const CUSTOM_EFFECTS: Readonly<Record<string, CustomImpl>> = {
  /** Token death: glowing cracks and a violet light, then the fractured token bursts. */
  tokenShatter: (params) => [
    { kind: 'shatter', at: 0, on: 'target', burstAt: num(params, 'burstAt', 0.3) },
  ],
  /** Divine shield pops into golden hex shards. */
  shieldShatter: () => [{ kind: 'overlay', at: 0, on: 'target', overlay: 'divineShield', action: 'pop' }],
  /** Frost shell grows over the token: frost patch, snow swirl, shell gain. */
  iceShellGrow: () => [
    { kind: 'decal', at: 0, on: 'target', decal: 'frost', fadeAfter: 1.4, size: 1.25 },
    { kind: 'burst', at: 0, on: 'target', particles: 'snow', count: 26, shape: 'ring', radius: 0.9, direction: 'inward', orbit: 2.2 },
    { kind: 'overlay', at: 0.08, on: 'target', overlay: 'frostShell', action: 'gain' },
  ],
  /** Legendary arrival: rotating god-rays behind the token and a column of light. */
  godRays: (params) => [
    { kind: 'godRays', at: 0, on: 'target', duration: num(params, 'duration', 1.8), size: num(params, 'size', 2.4), color: '#FFE7A3' },
    { kind: 'column', at: 0, on: 'target', duration: 1.1, style: 'light', height: 4.2, radius: 0.75, color: '#FFE7A3' },
  ],
};

export function customLayers(impl: string, params: CustomParams | undefined): readonly EffectLayer[] | null {
  const fn = CUSTOM_EFFECTS[impl];
  return fn ? fn(params ?? {}) : null;
}
