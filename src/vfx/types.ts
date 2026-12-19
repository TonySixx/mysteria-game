import type { Element } from '../domain/types';

/**
 * Declarative VFX descriptions. PURE DATA: no three.js imports, so the director can read
 * timings without loading the renderer, and ~150 card effects can be authored and tuned as
 * data (WP-VFX-CONTENT) without touching the runtime (WP-VFX-CORE). Authoring guide with worked
 * examples: `src/vfx/README.md`.
 *
 * An effect is a list of layers built from a closed set of primitives. Times are seconds from
 * the effect start at 1× speed; the runtime scales them with the director's playback rate.
 * Colours are theme tokens (`'core'`, `'highlight'`, …) resolved against the effect's element,
 * so one descriptor recolours itself for every school, or literal `#RRGGBB` strings.
 */

/** `<group>.<name>`, e.g. `spell.fireball`, `impact.melee`, `keyword.divineShield.pop`. */
export type EffectId = string;

export type Vec3 = readonly [number, number, number];

/**
 * Where a layer happens.
 * - Entity anchors follow the cue: `source` (caster), `target` (first target), `allTargets`
 *   (the layer runs once per target), `sourceSide` / `targetSide` (centre of that side's unit
 *   row), `boardCenter`.
 * - `{ world }` is a fixed point on the table (world units, y up, +z = local player).
 * - `{ screen }` is a point in normalised screen coordinates (−1…1, y up) at `depth` world
 *   units in front of the camera (default 6) — for camera-facing flourishes.
 */
/** `opposingHero`: the hero of the side opposite the source (a play with no target, e.g. Mind Theft). */
export type EntityAnchor = 'source' | 'target' | 'allTargets' | 'sourceSide' | 'targetSide' | 'boardCenter' | 'opposingHero';
export type Anchor = EntityAnchor | { world: Vec3 } | { screen: readonly [number, number]; depth?: number };

/**
 * A colour: a token resolved against the element theme (`ElementTheme` in `themes.ts`) or a
 * literal `#RRGGBB`. `side` is the caster's ownership colour (teal mine / magenta theirs).
 */
export type ThemeColor = 'core' | 'highlight' | 'trail' | 'accent' | 'dark' | 'number' | 'side' | 'white' | `#${string}`;

/** Toon colour ramps (rows of `ramps.png`): `element` = the effect's element ramp. */
export type RampRef =
  | 'element'
  | 'fire'
  | 'frost'
  | 'lightning'
  | 'arcane'
  | 'holy'
  | 'shadow'
  | 'nature'
  | 'physical'
  | 'heal'
  | 'shieldGold'
  | 'ice'
  | 'poison'
  | 'runeMagenta'
  | 'teal'
  | 'smoke';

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
  | 'lightningSparks'
  | 'flames'
  | 'glowMotes'
  | 'rocks'
  | 'hexShards'
  | 'healCrosses'
  | 'skulls';

/** Emission volume of a particle layer, centred on the anchor. */
export type EmitterShape = 'point' | 'sphere' | 'hemisphere' | 'disc' | 'ring' | 'column' | 'token';

/** Direction particles are launched in. */
export type EmitterDirection =
  /** Away from the emitter centre (bursts, explosions). */
  | 'radial'
  /** Up, spread by `spread` (fountains, rising motes). */
  | 'up'
  /** Toward the emitter centre (implosions, drains). */
  | 'inward'
  /** Along the flight direction of the source→target line (impact splashes). */
  | 'forward'
  /** Away from the source (spray behind the target). */
  | 'backward'
  /** Random direction. */
  | 'random';

/** Shared by every layer. */
/**
 * What happened to one target of a play (`fx.effect.outcomes`, parallel to `targets`). Mirrors
 * `FxOutcome` in `match/cues` (kept in sync by a type check in `vfx/runtime/VfxStage`).
 */
export type VfxOutcome =
  | 'damage'
  | 'lethal'
  | 'shieldPop'
  | 'heal'
  | 'buff'
  | 'debuff'
  | 'freeze'
  | 'keyword'
  | 'summon'
  | 'transform'
  | 'control'
  | 'bounce'
  | 'draw'
  | 'mana'
  | 'swap'
  | 'counter'
  | 'none';

/** How the play picked its targets (`fx.effect.targetMode`). */
export type VfxTargetMode = 'chosen' | 'random';

interface LayerBase {
  /** Start time in seconds from the effect start. */
  at: number;
  /**
   * Per-target variants: the layer fires for a target only when that target's outcome is in the
   * list (e.g. Holy Nova: damage layers `when: ['damage', 'lethal']`, heal layers
   * `when: ['heal']`). Per-target layers (`allTargets`, `target`) test their own target; other
   * layers fire when ANY target matches. A play without outcomes fires every `when` layer
   * (information is never removed).
   */
  when?: readonly VfxOutcome[];
  /** Only for plays whose targets were `chosen` by the player or picked at `random`. A play without a mode fires both. */
  mode?: VfxTargetMode;
  /** Offset from the anchor in world units (y up). Entity anchors already sit on the token top. */
  offset?: Vec3;
  /** Re-resolve the anchor every frame so the layer follows a moving token. Default true for overlays/auras. */
  follow?: boolean;
  /** Only play on this tier or higher (graceful degradation). */
  minTier?: 'medium' | 'high';
  /** Reduced motion: `skip` drops the layer, `keep` (default) plays it calmer. */
  reducedMotion?: 'skip' | 'keep';
  /** Several targets (`allTargets`): delay between consecutive targets in seconds. */
  stagger?: number;
}

/** Optional tuning of a particle preset. Unset fields keep the preset's values. */
export interface ParticleTuning {
  /** Launch speed in world units / s (× random 0.6–1). */
  speed?: number;
  /** Lifetime in seconds (× random 0.7–1). */
  life?: number;
  /** Start size in world units. */
  size?: number;
  /** End size as a fraction of the start size. */
  sizeEnd?: number;
  /** Downward acceleration (negative = rises). */
  gravity?: number;
  /** Linear drag (1/s): higher stops faster. */
  drag?: number;
  /** Cone half-angle in degrees for `up`/`forward`/`backward` directions. */
  spread?: number;
  /** Curl-ish wobble amplitude (world units). */
  turbulence?: number;
  /** Spin around the vertical axis through the anchor (rad/s) — spirals, vortices. */
  orbit?: number;
  /** Pull toward the anchor over the particle's life, 0…1 (implosions, drains). */
  attract?: number;
  /** Start colour and end colour (theme tokens or hex). */
  color?: ThemeColor;
  colorEnd?: ThemeColor;
  /** White-hot core amount 0…1 (toon banded). */
  hot?: number;
  /** 'add' glows (energy), 'alpha' covers (smoke, rocks, leaves). */
  blend?: 'add' | 'alpha';
  /** Brightness multiplier (bloom on medium/high; clamped by the runtime). */
  intensity?: number;
}

export type EffectLayer =
  /** Rune sigil on the ground that ignites (scales in, glyph ring spins) and dissolves. */
  | (LayerBase & {
      kind: 'castCircle';
      on: Anchor;
      duration: number;
      scale?: number;
      color?: ThemeColor;
      /** Glyph-ring rotation speed in turns per second (default 0.25, negative = clockwise). */
      spin?: number;
      /** `rune` (default), `holy` (sun glyph), `hex` (honeycomb), `star` (pentagram). */
      style?: 'rune' | 'holy' | 'hex' | 'star';
    })
  /** A projectile on a curved path with a head sprite and a trail. One per target for `allTargets`. */
  | (LayerBase & {
      kind: 'projectile';
      from: Anchor;
      to: Anchor;
      /** Flight time in seconds; the hit lands at `at + travel` (+ stagger). */
      travel: number;
      /** Arc height in world units (up). */
      arc: number;
      model: 'orb' | 'bolt' | 'shard' | 'arrow' | 'skull' | 'leaf';
      trail?: 'ribbon' | 'sparks' | 'runes' | 'smoke';
      scale?: number;
      /** Sideways bend of the path in world units (signed; default: a small seeded bend). */
      curve?: number;
      /** Corkscrew around the path: radius (world units) and turns. */
      spiral?: { radius: number; turns: number };
      /** `accelerate` (default for orbs: slow launch, fast hit), `linear`, `decelerate`. */
      ease?: 'linear' | 'accelerate' | 'decelerate';
      color?: ThemeColor;
      /** Ribbon colour ramp; fire uses the arcane `runeMagenta` ribbon by default (style bible). */
      trailRamp?: RampRef;
      /** Ribbon width in world units (default 0.34 × scale). */
      trailWidth?: number;
      /** Effect to play where (and when) each projectile lands, e.g. `impact.fire`. */
      impact?: EffectId;
    })
  /** A beam between two anchors. `chain` links source → t1 → t2 … one hop per `stagger`. */
  | (LayerBase & {
      kind: 'beam';
      from: Anchor;
      to: Anchor;
      duration: number;
      style: 'lightning' | 'holy' | 'arcane' | 'shadow';
      width?: number;
      chain?: boolean;
      /** Side branches for lightning (default 2). */
      branches?: number;
      color?: ThemeColor;
    })
  /** A particle burst (all at once) or, with `emitFor`, a stream over that many seconds. */
  | (LayerBase &
      ParticleTuning & {
        kind: 'burst';
        on: Anchor;
        particles: ParticlePreset;
        count: number;
        /** Legacy alias of `life` (seconds). */
        duration?: number;
        shape?: EmitterShape;
        /** Shape radius in world units (default by preset). */
        radius?: number;
        direction?: EmitterDirection;
        /** Spread the `count` particles over this many seconds instead of one burst. */
        emitFor?: number;
      })
  /** Expanding ring: on the ground (default), standing up facing the camera, or a dome. */
  | (LayerBase & {
      kind: 'shockwave';
      on: Anchor;
      radius: number;
      duration?: number;
      color?: ThemeColor;
      /** Ring band thickness as a fraction of the radius (default 0.22). */
      thickness?: number;
      style?: 'ground' | 'upright' | 'dome';
    })
  /** Ground decal that fades after `fadeAfter` seconds (dissolve). */
  | (LayerBase & {
      kind: 'decal';
      on: Anchor;
      decal: 'scorch' | 'frost' | 'rune' | 'crack' | 'holyGlyph' | 'lightPool';
      fadeAfter: number;
      /** Radius in world units (default 1.1). */
      size?: number;
      color?: ThemeColor;
    })
  /**
   * Impact flash. Inked comic shapes (alpha-blended with a dark ink edge): `starburst`
   * (default), `rays` (ray fan / speed lines), `cross` (thin flare). Light: `glow`, `ring`.
   * Limits (`FLASH_LIMITS` in registry.ts): light ≤ 1.2 radius; inked ≤ 1.76 (2.2 token radii),
   * and above 1.2 only for ≤ 0.25 s and on one target (a multi-target play draws them at 1.2).
   */
  | (LayerBase & {
      kind: 'flash';
      on: Anchor;
      duration?: number;
      /** Radius in world units (default 1.0). */
      size?: number;
      color?: ThemeColor;
      style?: 'starburst' | 'glow' | 'cross' | 'ring' | 'rays';
      /** `rays`: number of rays (default 14). */
      rays?: number;
    })
  /** Pillar of light/fire/frost/shadow rising from the anchor. */
  | (LayerBase & {
      kind: 'column';
      on: Anchor;
      duration: number;
      height?: number;
      radius?: number;
      color?: ThemeColor;
      style?: 'light' | 'fire' | 'frost' | 'shadow';
    })
  /** Radiating god-rays behind the anchor (legendary, holy). */
  | (LayerBase & { kind: 'godRays'; on: Anchor; duration: number; size?: number; color?: ThemeColor; rays?: number })
  /** Energy ribbon wrapping around the anchor in a helix (buffs, heals, summons). */
  | (LayerBase & {
      kind: 'ribbon';
      on: Anchor;
      duration: number;
      turns?: number;
      height?: number;
      radius?: number;
      width?: number;
      ramp?: RampRef;
      /** Draw runes along the ribbon. */
      runes?: boolean;
      /** 'up' (default) or 'down' (debuffs). */
      direction?: 'up' | 'down';
    })
  /** Ground light pulse: the stone lights up under the anchor (cheap fake light). */
  | (LayerBase & { kind: 'light'; on: Anchor; duration: number; radius?: number; color?: ThemeColor; intensity?: number })
  /** Token death: cracks glow, then the pre-fractured token bursts at `burstAt` (default impactAt). */
  | (LayerBase & { kind: 'shatter'; on: Anchor; burstAt?: number; color?: ThemeColor })
  /** Signals a persistent token overlay (divine shield, frost shell, taunt…): hit ripple, pop, break. */
  | (LayerBase & {
      kind: 'overlay';
      on: Anchor;
      overlay: 'divineShield' | 'frostShell' | 'taunt' | 'stealth' | 'silence';
      action: 'gain' | 'hit' | 'pop';
      /**
       * Only notify the board (its overlay material animates gain/hit/pop); the runtime draws
       * nothing itself. Default false: a ring flash plus shards (pop) or motes (gain).
       */
      quiet?: boolean;
    })
  | (LayerBase & { kind: 'screenShake'; level: 'light' | 'medium' | 'heavy' })
  /** Freeze-frame (real milliseconds). Skipped with reduced motion. */
  | (LayerBase & { kind: 'hitStop'; ms: number })
  /** Slow motion (real milliseconds). Skipped with reduced motion. */
  | (LayerBase & { kind: 'slowMotion'; ms: number })
  /** A sound at this moment (ids from the SFX packs). */
  | (LayerBase & { kind: 'sound'; id: string })
  /**
   * Composition: play another registered effect here. Its `source`/`target` anchors are
   * remapped (`on` becomes the nested effect's target; `from` its source). Its element is
   * inherited unless `element` is set.
   */
  | (LayerBase & { kind: 'effect'; effect: EffectId; on?: Anchor; from?: Anchor; element?: Element })
  /** Escape hatch: a named effect implemented in code (`src/vfx/custom/<impl>.ts`). */
  | (LayerBase & { kind: 'custom'; impl: string; on?: Anchor; params?: Record<string, number | string | boolean> });

export type EffectLayerKind = EffectLayer['kind'];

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
  /**
   * Sounds (ids from the SFX manifest). The runtime is their only emitter, as `sfx.play` cues at
   * the real times: `start` once, `impact` at the impact and again for staggered targets (up to
   * 4 per play), `travel` as a loop per projectile in flight (pan glides source → target, max 3
   * per play), `loop` while a looping effect runs. Loops are start/stop pairs. Silent during
   * catch-up.
   */
  sound?: { start?: string; impact?: string; travel?: string; loop?: string };
  /**
   * Repeat the layers every `period` seconds until the handle is stopped (auras, channels).
   * Looping effects never block the director: their timing is the first period.
   */
  loop?: { period: number };
}

export interface EffectTiming {
  impactAt: number;
  duration: number;
  hold: number;
}
