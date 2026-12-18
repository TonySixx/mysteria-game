import type { Element } from '../domain/types';

/**
 * Declarative VFX descriptions. PURE DATA: no three.js imports, so the director can read
 * timings without loading the renderer, and effects can be tuned without touching code.
 *
 * An effect is a list of layers built from the shared primitives (VFX runtime, WP-VFX-CORE).
 * Times are seconds from the effect start at 1× speed; the runtime scales them with the
 * director's playback rate.
 */

/** `<group>.<name>`, e.g. `spell.fireball`, `impact.melee`, `keyword.divineShield.pop`. */
export type EffectId = string;

export type Anchor = 'source' | 'target' | 'allTargets' | 'sourceSide' | 'targetSide' | 'boardCenter';

export type ParticlePreset =
  | 'embers'
  | 'sparks'
  | 'snow'
  | 'iceShards'
  | 'starMotes'
  | 'feathers'
  | 'smoke'
  | 'leaves'
  | 'dust'
  | 'runes'
  | 'crystalShards'
  | 'lightningSparks';

export type EffectLayer =
  | { kind: 'castCircle'; at: number; on: Anchor; duration: number; scale?: number }
  | {
      kind: 'projectile';
      at: number;
      from: Anchor;
      to: Anchor;
      travel: number;
      arc: number;
      model: 'orb' | 'bolt' | 'shard' | 'arrow' | 'skull' | 'leaf';
      trail?: 'ribbon' | 'sparks' | 'runes' | 'smoke';
      scale?: number;
    }
  | { kind: 'beam'; at: number; from: Anchor; to: Anchor; duration: number; style: 'lightning' | 'holy' | 'arcane' | 'shadow' }
  | { kind: 'burst'; at: number; on: Anchor; particles: ParticlePreset; count: number; speed?: number; duration?: number }
  | { kind: 'shockwave'; at: number; on: Anchor; radius: number; duration?: number }
  | { kind: 'decal'; at: number; on: Anchor; decal: 'scorch' | 'frost' | 'rune' | 'crack' | 'holyGlyph'; fadeAfter: number }
  | { kind: 'flash'; at: number; on: Anchor; duration?: number }
  | { kind: 'column'; at: number; on: Anchor; duration: number; height?: number }
  | { kind: 'screenShake'; at: number; level: 'light' | 'medium' | 'heavy' }
  | { kind: 'hitStop'; at: number; ms: number }
  | { kind: 'slowMotion'; at: number; ms: number }
  /** Escape hatch: a named effect implemented in code (`src/vfx/custom/<name>.ts`). */
  | { kind: 'custom'; at: number; impl: string; params?: Record<string, number | string | boolean> };

export interface EffectDescriptor {
  id: EffectId;
  element: Element;
  /** When the hit lands: state changes of the beat (damage, freeze…) commit at this time. */
  impactAt: number;
  /** Total length including tails (fading particles, decals). */
  duration: number;
  /** When the timeline may continue with the next beat. Defaults to `impactAt + 0.25`. */
  hold?: number;
  layers: readonly EffectLayer[];
  /** Sounds played by the runtime (ids from the SFX manifest). */
  sound?: { start?: string; impact?: string };
}

export interface EffectTiming {
  impactAt: number;
  duration: number;
  hold: number;
}
