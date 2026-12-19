import type { Element } from '../../../domain/types';
import { ELEMENT_THEMES } from '../../themes';
import type { Anchor, EffectDescriptor, EffectLayer, ParticlePreset, RampRef, ThemeColor, VfxOutcome, VfxTargetMode } from '../../types';

/**
 * WP-VFX-CONTENT authoring kit: the shared building blocks every effect file composes from.
 * Pure data builders (no three.js). This folder is not picked up by the registry glob
 * (`effects/*.ts` only), so it may export helpers instead of `effects`.
 *
 * House rules baked in here (orchestrator, binding):
 * - Readability: an impact is an inked SHAPE (starburst / cross / ring) no larger than ~1.5 token
 *   diameters (flash radius ≤ 1.2 world units at scale 1), full brightness for a few frames only;
 *   light pools are dim and small; tokens, stat gems and damage numbers stay legible at peak.
 * - No screen shake, hit-stop or slow motion in descriptors: the director adds those accents.
 * - Area effects stay inside the quad pool of the low tier (64): per target at most two quads on
 *   low (`lite`), extras are `minTier` gated.
 * - Sounds only on spell / hero-power cast, travel and impact (semantic cues own the rest).
 */

export type Layers = EffectLayer[];

/** Per-target spacing of area hits; equals the director's `cascade.area`. */
export const AREA_STAGGER = 0.045;

/** Literal colour of an element's theme slot (for layers that must not follow the request element). */
export function tone(el: Element, slot: 'core' | 'highlight' | 'trail' | 'accent' | 'dark'): ThemeColor {
  return ELEMENT_THEMES[el][slot] as ThemeColor;
}

/** Style-bible accents used across effects. */
export const INK = {
  violet: '#B678FF',
  violetDeep: '#6B2FD6',
  magenta: '#E83FCB',
  teal: '#2EE6D6',
  gold: '#FFC93C',
  goldPale: '#FFE9A8',
  stone: '#C3CAE4',
  stoneDark: '#5A6192',
  blood: '#E2324E',
  heal: '#6CF79A',
  mana: '#57D4FF',
  white: '#FFFFFF',
} as const satisfies Record<string, ThemeColor>;

export const n = (count: number, scale = 1): number => Math.max(1, Math.round(count * scale));

/**
 * Descriptor builder. Sound rules (`src/audio/match/README.md`): empty ids are dropped (physical
 * has only a cast sound), and `spell.shadow.impact` — 0.32 s of build-up before its transient — is
 * moved to a `sound` layer 0.32 s ahead of the impact.
 */
export function fx(d: EffectDescriptor): EffectDescriptor {
  const layers: Layers = d.layers.map(budgeted);
  // A flying projectile hums while in flight (`sound.travel`: one loop per projectile, runtime).
  const flies = layers.some((l) => l.kind === 'projectile');
  const travel = d.sound?.travel ?? (flies && d.element !== 'physical' ? `spell.${d.element}.travel` : undefined);
  if (!d.sound && !travel) return { ...d, layers };
  const start = d.sound?.start;
  const impact = d.sound?.impact;
  let late = impact;
  if (impact === 'spell.shadow.impact') {
    layers.push({ kind: 'sound', at: Math.max(0, Math.round((d.impactAt - SHADOW_BUILDUP) * 1000) / 1000), id: impact });
    late = undefined;
  }
  const sound = { ...(start ? { start } : {}), ...(late ? { impact: late } : {}), ...(travel ? { travel } : {}) };
  const out: EffectDescriptor = { ...d, layers };
  if (sound.start || sound.impact || sound.travel) out.sound = sound;
  else delete out.sound;
  return out;
}

/**
 * House limits applied to every layer: flash radius ≤ 1.2 (registry readability limit); ground
 * decals fade quickly (they are tails the quad pool reclaims last); per-target rune circles are a
 * medium-tier luxury (on low the caster's circle and the hits carry the read).
 */
function budgeted(l: EffectLayer): EffectLayer {
  if (l.kind === 'flash') {
    const inked = l.style === undefined || l.style === 'starburst' || l.style === 'cross' || l.style === 'rays';
    const size = Math.min(l.size ?? 1, inked ? FLASH_INKED_MAX : FLASH_MAX);
    const big = inked && size > FLASH_MAX;
    const duration = big ? Math.min(l.duration ?? BIG_INKED_DURATION, BIG_INKED_DURATION) : l.duration;
    if (size !== (l.size ?? 1) || duration !== l.duration) return { ...l, size, ...(duration !== undefined ? { duration } : {}) };
    return l;
  }
  if (l.kind === 'decal' && l.fadeAfter > DECAL_FADE_MAX) return { ...l, fadeAfter: DECAL_FADE_MAX };
  if (l.kind === 'castCircle' && l.on === 'allTargets' && !l.minTier) return { ...l, minTier: 'medium' };
  return l;
}

/** Longest a ground decal holds before fading (s). */
const DECAL_FADE_MAX = 0.55;

/** Largest light flash radius (`glow`, `ring`; registry `FLASH_LIMITS.lightRadius`). */
export const FLASH_MAX = 1.2;
/** Largest inked flash radius (`starburst`, `cross`, `rays`: 2.2 token radii; `FLASH_LIMITS.inkedRadius`). */
export const FLASH_INKED_MAX = 1.76;
/** An inked flash above `FLASH_MAX` lasts at most this long (`FLASH_LIMITS.bigInkedDuration`). */
export const BIG_INKED_DURATION = 0.25;

/** Build-up of `spell.shadow.impact` before its transient (audio README). */
const SHADOW_BUILDUP = 0.32;

/** Ids a descriptor may name (audio README); everything else has a semantic cue owned by audio. */
export const DESCRIPTOR_SOUND = /^(spell\.(fire|frost|lightning|arcane|holy|shadow|nature)\.(cast|impact|aoe)|spell\.physical\.cast|unit\.silence|unit\.copy)$/;
/** Travel loops (`sound.travel` only). */
export const TRAVEL_SOUND = /^spell\.(fire|frost|lightning|arcane|holy|shadow|nature)\.travel$/;

/** Offsets `at` of every layer (for re-timing a block of layers). */
export function shift(layers: readonly EffectLayer[], dt: number): Layers {
  return layers.map((l) => ({ ...l, at: Math.round((l.at + dt) * 1000) / 1000 }));
}

/** Latest start of any layer, for picking a descriptor duration. */
export function lastStart(layers: readonly EffectLayer[]): number {
  let t = 0;
  for (const l of layers) {
    let end = l.at;
    if (l.kind === 'projectile') end = l.at + l.travel;
    else if ('duration' in l && typeof l.duration === 'number' && l.kind !== 'burst' && l.kind !== 'flash' && l.kind !== 'shockwave') end = l.at + l.duration;
    else if (l.kind === 'burst' && l.emitFor) end = l.at + l.emitFor;
    t = Math.max(t, end);
  }
  return t;
}

// ─────────────────────────────────────────────────────────────────────────── impacts

export interface HitOpts {
  /** Where (default `allTargets`). */
  on?: Anchor;
  at: number;
  /** Per-target delay for `allTargets` (default `AREA_STAGGER`). */
  stagger?: number;
  /** Size / count multiplier (1 = one ordinary spell hit on a token). */
  scale?: number;
  /** Area mode: at most two quads per target on low/medium, ground extras on high only. */
  lite?: boolean;
  /**
   * Outcome variants (default true): the element hit plays on targets that took the blow; a
   * killing blow adds weight, a divine shield deflects (the shield pop itself is the keyword fx),
   * a target the spell did nothing to fizzles. The director sends outcomes with every play; a play
   * without them (gallery, previews) shows every variant.
   */
  outcomes?: boolean;
}

/** Outcomes that show the full element hit (everything but a blocked or empty blow). */
export const STRUCK: readonly VfxOutcome[] = ['damage', 'lethal', 'freeze', 'debuff', 'transform', 'control', 'bounce', 'keyword', 'counter', 'swap', 'summon', 'buff', 'heal', 'draw', 'mana'];
export const KILLED: readonly VfxOutcome[] = ['lethal'];
export const SHIELDED: readonly VfxOutcome[] = ['shieldPop'];
export const NOTHING: readonly VfxOutcome[] = ['none'];
export const HARMED: readonly VfxOutcome[] = ['damage', 'lethal', 'shieldPop', 'freeze', 'debuff', 'transform', 'control', 'bounce', 'counter'];
export const HELPED: readonly VfxOutcome[] = ['heal', 'buff', 'keyword', 'summon', 'draw', 'mana'];

/** Restricts layers to targets with one of `when` (per-target layers test their own target). */
export function only(when: readonly VfxOutcome[], layers: readonly EffectLayer[]): Layers {
  return layers.map((l) => ({ ...l, when }));
}

interface HitCtx {
  on: Anchor;
  at: number;
  stagger: number | undefined;
  s: number;
  extra: 'medium' | 'high';
  ground: 'medium' | 'high';
}

function hitCtx(o: HitOpts): HitCtx {
  const on = o.on ?? 'allTargets';
  return {
    on,
    at: o.at,
    stagger: on === 'allTargets' ? (o.stagger ?? AREA_STAGGER) : undefined,
    s: o.scale ?? 1,
    extra: o.lite ? 'high' : 'medium',
    ground: o.lite ? 'high' : 'medium',
  };
}

/** Common fields of a per-target layer. */
function base(c: HitCtx, dt = 0): { at: number; on: Anchor; stagger?: number } {
  const at = Math.round((c.at + dt) * 1000) / 1000;
  return c.stagger === undefined ? { at, on: c.on } : { at, on: c.on, stagger: c.stagger };
}

/**
 * Element impact at a token or hero: one inked flash shape, element debris, and (tier gated) a
 * ground ring, a decal and a dim light pool. Silhouettes differ per element:
 * fire = ragged starburst + rising flames + dark smoke; frost = crisp cross + ice shards;
 * lightning = sharp cross + jittering sparks + crack; arcane = starburst + rising runes + ring;
 * holy = golden cross + light lance (from the caller) + feathers; shadow = imploding ring +
 * inward smoke + skull; nature = swirl of leaves + green glow; physical = white starburst +
 * stone chips + dust.
 */
export function hit(el: Element, o: HitOpts): Layers {
  const c = hitCtx(o);
  const struck = [...elementHit(el, c), ...anatomy(el, c)];
  if (o.outcomes === false) return struck;
  return [...only(STRUCK, struck), ...only(KILLED, killingBlow(c)), ...only(SHIELDED, deflect(c)), ...only(NOTHING, fizzle(c))];
}

/**
 * Extra weight on a killing blow (outcomes reach every play now, so this only fires on kills): an
 * ink ring snaps out, heavy stone chips and dust burst off the token, an upright ring and a violet
 * crack mark the stone. The shatter itself is the `unit.die` / `unit.death` beat that follows.
 */
function killingBlow(c: HitCtx): Layers {
  const s = c.s;
  return [
    { kind: 'flash', ...base(c, 0.03), style: 'ring', size: Math.min(1.2, 1.0 * s), duration: 0.16, color: INK.white, minTier: 'medium' },
    // Full weight: the biggest inked shapes the readability rules allow, for one beat.
    { kind: 'flash', ...base(c, 0.02), style: 'rays', rays: 18, size: 1.76, duration: 0.24, color: INK.goldPale },
    { kind: 'flash', ...base(c, 0.05), style: 'starburst', size: Math.min(1.45, 1.2 * s), duration: 0.18, color: INK.goldPale, minTier: 'medium' },
    { kind: 'burst', ...base(c, 0.03), particles: 'sparks', count: n(16, s), direction: 'radial', speed: 14, drag: 3, life: 0.3, size: 0.18 * s, color: INK.white, colorEnd: INK.gold },
    { kind: 'burst', ...base(c, 0.02), particles: 'rocks', count: n(9, s), shape: 'token', direction: 'radial', speed: 4.6, gravity: 9, size: 0.24 * s, color: '#6A6F96' },
    { kind: 'burst', ...base(c, 0.03), particles: 'dust', count: n(8, s), shape: 'ring', radius: 0.6 * s, direction: 'radial', speed: 2.2, life: 0.6, minTier: c.extra },
    { kind: 'shockwave', ...base(c, 0.03), style: 'upright', radius: 1.1 * s, duration: 0.24, thickness: 0.1, color: INK.white, minTier: c.extra },
    { kind: 'decal', ...base(c), decal: 'crack', size: 1.0 * s, fadeAfter: 0.7, color: INK.violet, minTier: c.ground },
  ];
}

/** The blow glances off a divine shield: a few gold sparks (the pop is `keyword.divineShield.pop`). */
function deflect(c: HitCtx): Layers {
  return [{ kind: 'burst', ...base(c), particles: 'sparks', count: n(9, c.s), shape: 'sphere', radius: 0.7 * c.s, direction: 'radial', speed: 6.5, life: 0.22, color: INK.goldPale, colorEnd: INK.gold }];
}

/** Nothing happened: the magic fizzles into a grey puff. */
function fizzle(c: HitCtx): Layers {
  return [
    { kind: 'burst', ...base(c), particles: 'smoke', count: n(3, c.s), direction: 'up', speed: 0.8, life: 0.5, size: 0.3 * c.s, color: '#B8B4C8', colorEnd: '#8A869C' },
    { kind: 'burst', ...base(c), particles: 'sparks', count: n(5, c.s), direction: 'random', speed: 2, life: 0.25, color: '#C9C6D6' },
  ];
}

/** Ray-fan / debris / aftermath palette per element (literal colours: hits may play without an element). */
const AFTER: Record<Element, { fan: ThemeColor; ray: ThemeColor; rayEnd: ThemeColor; debris: ParticlePreset; debrisColor?: ThemeColor; linger: ParticlePreset; lingerColor: ThemeColor; lingerEnd: ThemeColor }> = {
  fire: { fan: '#FFC24A', ray: '#FFF4C2', rayEnd: '#FF7A2E', debris: 'embers', linger: 'embers', lingerColor: '#FF9A3C', lingerEnd: '#B8321C' },
  frost: { fan: '#8FE3FF', ray: '#FFFFFF', rayEnd: '#5FC8FF', debris: 'iceShards', debrisColor: '#BFF3FF', linger: 'snow', lingerColor: '#8FC8F0', lingerEnd: '#4F86C0' },
  lightning: { fan: '#7FF0FF', ray: '#FFFFFF', rayEnd: '#2FB8FF', debris: 'lightningSparks', debrisColor: '#9FF6FF', linger: 'glowMotes', lingerColor: '#4FD8FF', lingerEnd: '#1F6FB0' },
  arcane: { fan: '#C98AFF', ray: '#FFE9FF', rayEnd: '#9A4CFF', debris: 'starMotes', debrisColor: '#D9A6FF', linger: 'runes', lingerColor: '#B678FF', lingerEnd: '#5A2A9E' },
  holy: { fan: '#FFD95A', ray: '#FFFFFF', rayEnd: '#FFB020', debris: 'starMotes', debrisColor: '#FFD66B', linger: 'feathers', lingerColor: '#FFD66B', lingerEnd: '#C98A1E' },
  shadow: { fan: '#B678FF', ray: '#F0D2FF', rayEnd: '#6A1FA8', debris: 'glowMotes', debrisColor: '#9A4CFF', linger: 'smoke', lingerColor: '#4B2F7E', lingerEnd: '#1E0F33' },
  nature: { fan: '#8CF06E', ray: '#F2FFD9', rayEnd: '#2FB85A', debris: 'leaves', linger: 'glowMotes', lingerColor: '#5FD87A', lingerEnd: '#1F6B34' },
  physical: { fan: '#FFE08A', ray: '#FFFFFF', rayEnd: '#F2A23C', debris: 'rocks', debrisColor: '#5A5470', linger: 'dust', lingerColor: '#7A705E', lingerEnd: '#4A4438' },
};

/**
 * Shared per-hit anatomy on top of each element's own silhouette (D3: an explosion, not a sticker):
 * a 1–2 frame white core, 10 thick inked ray spikes at the full inked size for ≤ 0.25 s
 * (medium+; on low the element's own burst is the largest shape), velocity-stretched sparks,
 * inked debris thrown 1.5–2 token widths with gravity, and a dark, coloured aftermath that rolls
 * up for ~0.8 s (never paler than the floor).
 */
function anatomy(el: Element, c: HitCtx): Layers {
  const s = c.s;
  const a = AFTER[el];
  const heavy = el === 'physical' || el === 'frost' || el === 'fire';
  return [
    { kind: 'flash', ...base(c), style: 'glow', size: 0.5 * s, duration: 0.05, color: INK.white, minTier: 'medium' },
    { kind: 'flash', ...base(c), style: 'rays', rays: 10, size: Math.min(FLASH_INKED_MAX, 1.6 * s), duration: 0.22, color: a.fan, minTier: 'medium' },
    { kind: 'burst', ...base(c), particles: 'sparks', count: n(18, s), shape: 'sphere', radius: 0.2, direction: 'radial', speed: 13, drag: 3, life: 0.3, size: 0.24 * s, color: a.ray, colorEnd: a.rayEnd },
    { kind: 'burst', ...base(c, 0.01), particles: a.debris, count: n(12, s), direction: 'radial', speed: 6.5, gravity: heavy ? 9 : 3, life: 0.75, size: (el === 'physical' ? 0.22 : 0.26) * s, ...(a.debrisColor ? { color: a.debrisColor } : {}) },
    { kind: 'burst', ...base(c, 0.12), particles: a.linger, count: n(7, s), shape: 'token', direction: 'up', speed: 0.8, life: 0.85, size: (a.linger === 'smoke' || a.linger === 'dust' ? 0.4 : 0.22) * s, color: a.lingerColor, colorEnd: a.lingerEnd, minTier: 'medium' },
  ];
}

/**
 * An element's own lingering aftermath (0.3–0.5 s after a slam): its linger particles curling up
 * in saturated → dark element colours, plus a low ring of element smoke. Used by the legendary
 * signatures so the card's colour, not the shared gold, is the last thing seen.
 */
export function aftermath(el: Element, on: Anchor, at: number): Layers {
  const a = AFTER[el];
  return [
    { kind: 'burst', at, on, particles: a.linger, count: 12, shape: 'ring', radius: 0.7, direction: 'up', orbit: 2.5, speed: 0.9, life: 0.7, size: a.linger === 'smoke' || a.linger === 'dust' ? 0.42 : 0.26, color: a.lingerColor, colorEnd: a.lingerEnd },
    { kind: 'burst', at: at + 0.04, on, particles: 'smoke', count: 5, shape: 'ring', radius: 0.6, direction: 'radial', speed: 0.8, life: 0.6, size: 0.42, color: a.lingerEnd, colorEnd: '#1A1424', minTier: 'medium' },
  ];
}

/** Dark coloured smoke rolling up off the token after a hit (inked, never a pale wash). */
function darkSmoke(c: HitCtx, color: ThemeColor, end: ThemeColor, count = 5, dt = 0.1): EffectLayer {
  return { kind: 'burst', ...base(c, dt), particles: 'smoke', count: n(count, c.s), shape: 'token', direction: 'up', speed: 0.9, life: 0.9, size: 0.44 * c.s, color, colorEnd: end, minTier: c.extra };
}

/** A token-radius ground shock ring on the stone. */
function groundRing(c: HitCtx, color: ThemeColor, radius = 1.3): EffectLayer {
  return { kind: 'shockwave', ...base(c), radius: radius * c.s, duration: 0.3, thickness: 0.13, color, minTier: c.ground };
}

/** Short lightning forks / shadow tendrils lashing back onto the struck token. */
function lashes(c: HitCtx, style: 'lightning' | 'shadow', color: ThemeColor): Layers {
  const at = (dt: number) => base(c, dt);
  return [
    { kind: 'beam', ...withFrom(at(0.04)), offset: [0.95, 0.55, 0.35], to: c.on, duration: 0.16, style, width: 0.16, branches: 2, color, minTier: c.extra },
    { kind: 'beam', ...withFrom(at(0.1)), offset: [-0.85, 0.5, -0.3], to: c.on, duration: 0.14, style, width: 0.13, branches: 2, color, minTier: c.extra },
  ];
}

/** `base()` for a layer that starts `from` the hit anchor. */
function withFrom(b: { at: number; on: Anchor; stagger?: number }): { at: number; from: Anchor; stagger?: number } {
  return b.stagger === undefined ? { at: b.at, from: b.on } : { at: b.at, from: b.on, stagger: b.stagger };
}

function elementHit(el: Element, c: HitCtx): Layers {
  const s = c.s;
  // The element's own inked explosion: an outer saturated body up to the full inked size for one
  // beat (largest shape on every tier), a brighter inner body, a near-white core.
  const body = (outer: ThemeColor, inner: ThemeColor, style: 'starburst' | 'cross' = 'starburst', size = 1.4, dur = 0.2): Layers => [
    { kind: 'flash', ...base(c), style, size: Math.min(FLASH_INKED_MAX, size * s), duration: dur, color: outer },
    { kind: 'flash', ...base(c), style: 'starburst', size: 0.9 * s, duration: 0.15, color: inner, ...(c.extra === 'high' ? { minTier: 'medium' as const } : {}) },
    { kind: 'flash', ...base(c), style: 'starburst', size: 0.5 * s, duration: 0.07, color: '#FFFBEA', minTier: 'medium' },
  ];
  switch (el) {
    case 'fire':
      return [
        // Yellow-white core → gold → orange body; the ink rim gives the deep edge.
        ...body('#FF5A1C', '#FFC24A', 'starburst', 1.45),
        { kind: 'burst', ...base(c), particles: 'embers', count: n(18, s), direction: 'radial', speed: 5.6, gravity: 4, life: 0.6 },
        { kind: 'burst', ...base(c), particles: 'rocks', count: n(6, s), direction: 'radial', speed: 6, gravity: 9, life: 0.7, size: 0.2 * s, color: '#4A2A2A' },
        // Flame tongues lick the token for ~0.5 s, then dark smoke rolls up.
        { kind: 'burst', ...base(c, 0.04), particles: 'flames', count: n(10, s), shape: 'token', direction: 'up', size: 0.42 * s, life: 0.35, spread: 40, speed: 1.4, emitFor: 0.45 },
        darkSmoke(c, '#6A2A30', '#2A1420'),
        groundRing(c, '#FF7A2E'),
        { kind: 'decal', ...base(c), decal: 'scorch', size: 0.95 * s, fadeAfter: 0.55, minTier: c.ground },
        { kind: 'light', ...base(c), radius: 1.0 * s, duration: 0.35, intensity: 0.55, minTier: 'high' },
      ];
    case 'frost':
      return [
        ...body('#2F9BE8', '#BFF3FF', 'starburst', 1.35),
        { kind: 'flash', ...base(c), style: 'cross', size: Math.min(FLASH_INKED_MAX, 1.5 * s), duration: 0.16, color: INK.white, minTier: 'medium' },
        { kind: 'burst', ...base(c), particles: 'iceShards', count: n(14, s), direction: 'radial', speed: 6.5, gravity: 9, life: 0.7, size: 0.32 * s },
        { kind: 'burst', ...base(c), particles: 'snow', count: n(10, s), direction: 'radial', speed: 2.4, life: 0.9 },
        // Frost fog rolls off along the stone.
        { kind: 'burst', ...base(c, 0.1), particles: 'smoke', count: n(5, s), shape: 'ring', radius: 0.5, direction: 'radial', speed: 0.8, life: 1.0, size: 0.5 * s, color: '#5E8FC0', colorEnd: '#2F4A6E', minTier: c.extra },
        groundRing(c, '#8FE3FF'),
        { kind: 'decal', ...base(c), decal: 'frost', size: 0.95 * s, fadeAfter: 0.55, minTier: c.ground },
        { kind: 'light', ...base(c), radius: 0.95 * s, duration: 0.35, intensity: 0.5, minTier: 'high' },
      ];
    case 'lightning':
      return [
        ...body('#1F8FE0', '#BFF8FF', 'starburst', 1.3, 0.16),
        { kind: 'flash', ...base(c), style: 'cross', size: Math.min(FLASH_INKED_MAX, 1.6 * s), duration: 0.14, color: 'core', minTier: 'medium' },
        { kind: 'burst', ...base(c), particles: 'lightningSparks', count: n(12, s), direction: 'random', radius: 0.5 * s, shape: 'sphere', life: 0.3 },
        // Branching afterglow: forks keep lashing the token after the strike.
        ...lashes(c, 'lightning', '#9FF6FF'),
        darkSmoke(c, '#2E3A5A', '#141C30', 3, 0.12),
        groundRing(c, '#4FD8FF'),
        { kind: 'decal', ...base(c), decal: 'crack', size: 0.85 * s, fadeAfter: 0.5, color: 'core', minTier: c.ground },
        { kind: 'light', ...base(c), radius: 1.0 * s, duration: 0.22, intensity: 0.6, minTier: 'high' },
      ];
    case 'arcane':
      return [
        ...body('#7A2FE0', '#E7C8FF', 'starburst', 1.4),
        { kind: 'burst', ...base(c), particles: 'starMotes', count: n(14, s), direction: 'radial', speed: 3.6, life: 0.7 },
        { kind: 'burst', ...base(c, 0.04), particles: 'runes', count: n(4, s), direction: 'up', speed: 1.4, life: 0.8, size: 0.26 * s },
        darkSmoke(c, '#4A2A7A', '#1E0F33', 4),
        { kind: 'shockwave', ...base(c), radius: 0.9 * s, duration: 0.3, color: 'accent', style: 'upright', thickness: 0.12, minTier: c.extra },
        groundRing(c, '#B678FF'),
        { kind: 'decal', ...base(c), decal: 'rune', size: 0.85 * s, fadeAfter: 0.55, minTier: c.ground },
        { kind: 'light', ...base(c), radius: 0.95 * s, duration: 0.35, intensity: 0.5, minTier: 'high' },
      ];
    case 'holy':
      return [
        ...body('#F2A21C', '#FFE58A', 'starburst', 1.3),
        { kind: 'flash', ...base(c), style: 'cross', size: Math.min(FLASH_INKED_MAX, 1.5 * s), duration: 0.18, color: 'core', minTier: 'medium' },
        // Gold ray bloom behind the hit.
        { kind: 'godRays', ...base(c, 0.02), duration: 0.4, size: 1.6 * s, rays: 12, color: '#FFD95A', minTier: c.extra },
        { kind: 'burst', ...base(c), particles: 'starMotes', count: n(12, s), direction: 'radial', speed: 3.4, life: 0.7, color: 'highlight', colorEnd: 'core' },
        { kind: 'burst', ...base(c, 0.03), particles: 'feathers', count: n(4, s), direction: 'up', speed: 1.4, life: 1.0, size: 0.22 * s, color: '#FFD66B' },
        groundRing(c, '#FFC93C'),
        { kind: 'decal', ...base(c), decal: 'holyGlyph', size: 0.85 * s, fadeAfter: 0.55, minTier: c.ground },
        { kind: 'light', ...base(c), radius: 1.0 * s, duration: 0.4, intensity: 0.55, minTier: 'high' },
      ];
    case 'shadow':
      return [
        // An inked black-violet blast with a violet heart, tendrils lashing back onto the token.
        ...body('#3B1747', '#B678FF', 'starburst', 1.4),
        { kind: 'flash', ...base(c), style: 'ring', size: 0.95 * s, duration: 0.22, color: 'highlight', minTier: 'medium' },
        { kind: 'burst', ...base(c), particles: 'smoke', count: n(6, s), shape: 'sphere', radius: 0.8 * s, direction: 'inward', attract: 0.8, color: '#3B1747', colorEnd: '#1A0F2E', size: 0.45 * s, life: 0.6, speed: 1.6 },
        { kind: 'burst', ...base(c), particles: 'glowMotes', count: n(12, s), shape: 'sphere', radius: 0.9 * s, direction: 'inward', attract: 0.9, color: 'highlight', life: 0.5, speed: 2 },
        ...lashes(c, 'shadow', '#9A4CFF'),
        { kind: 'burst', ...base(c, 0.08), particles: 'skulls', count: 1, direction: 'up', speed: 1.2, life: 0.8, size: 0.32 * s, minTier: c.extra },
        { kind: 'decal', ...base(c), decal: 'rune', size: 0.85 * s, fadeAfter: 0.55, color: 'core', minTier: c.ground },
        { kind: 'light', ...base(c), radius: 0.95 * s, duration: 0.4, intensity: 0.5, color: 'accent', minTier: 'high' },
      ];
    case 'nature':
      return [
        ...body('#1F9E4A', '#B8FF8C', 'starburst', 1.35),
        { kind: 'burst', ...base(c), particles: 'leaves', count: n(16, s), direction: 'radial', speed: 4, life: 0.9, orbit: 3 },
        { kind: 'burst', ...base(c), particles: 'glowMotes', count: n(8, s), direction: 'up', speed: 1.6, life: 0.7, color: 'core' },
        darkSmoke(c, '#2E5A34', '#14301C', 4),
        groundRing(c, '#6CF79A'),
        { kind: 'decal', ...base(c), decal: 'crack', size: 0.8 * s, fadeAfter: 0.55, color: 'trail', minTier: c.ground },
        { kind: 'light', ...base(c), radius: 0.95 * s, duration: 0.35, intensity: 0.5, minTier: 'high' },
      ];
    case 'physical':
    default:
      return [
        ...body('#E8A52C', '#FFF1C9', 'starburst', 1.3, 0.18),
        { kind: 'burst', ...base(c), particles: 'sparks', count: n(14, s), direction: 'radial', speed: 8, life: 0.32 },
        { kind: 'burst', ...base(c, 0.02), particles: 'dust', count: n(6, s), shape: 'ring', radius: 0.55 * s, direction: 'radial', speed: 1.8, life: 0.6, color: '#8A7F6E', colorEnd: '#5A5244' },
        groundRing(c, '#F2C14E', 1.2),
        { kind: 'decal', ...base(c), decal: 'crack', size: 0.75 * s, fadeAfter: 0.5, color: '#8A7F6E', minTier: c.ground },
      ];
  }
}

// ─────────────────────────────────────────────────────────────────────────── casting

const CIRCLE: Record<Element, { style: 'rune' | 'holy' | 'hex' | 'star'; color: ThemeColor; spin: number }> = {
  fire: { style: 'rune', color: '#FF7A2E', spin: 0.35 },
  frost: { style: 'hex', color: 'core', spin: -0.15 },
  lightning: { style: 'rune', color: 'core', spin: 0.8 },
  arcane: { style: 'star', color: 'core', spin: 0.3 },
  holy: { style: 'holy', color: 'core', spin: 0.12 },
  shadow: { style: 'star', color: 'highlight', spin: -0.35 },
  nature: { style: 'rune', color: 'core', spin: 0.25 },
  physical: { style: 'hex', color: '#F2C14E', spin: 0.2 },
};

/** Rune circle + gathering motes at the caster (anticipation). */
export function charge(el: Element, o: { on?: Anchor; at?: number; duration: number; scale?: number; motes?: boolean }): Layers {
  const on = o.on ?? 'source';
  const at = o.at ?? 0;
  const s = o.scale ?? 1;
  const circle = CIRCLE[el];
  const layers: Layers = [{ kind: 'castCircle', at, on, duration: o.duration, scale: 0.8 * s, style: circle.style, color: circle.color, spin: circle.spin }];
  if (o.motes !== false) {
    const preset = el === 'fire' ? 'embers' : el === 'frost' ? 'snow' : el === 'lightning' ? 'lightningSparks' : el === 'nature' ? 'leaves' : el === 'physical' ? 'sparks' : 'glowMotes';
    layers.push({
      kind: 'burst',
      at,
      on,
      particles: preset,
      count: n(el === 'lightning' ? 8 : 12, s),
      shape: 'ring',
      radius: 1.0 * s,
      direction: 'inward',
      attract: 0.7,
      speed: 1.4,
      life: Math.max(0.25, o.duration * 0.6),
      emitFor: Math.min(0.15, o.duration * 0.5),
      color: el === 'fire' ? 'accent' : 'highlight',
      minTier: 'medium',
    });
  }
  return layers;
}

// ─────────────────────────────────────────────────────────────────────────── projectiles

interface BoltSpec {
  model: 'orb' | 'bolt' | 'shard' | 'arrow' | 'skull' | 'leaf';
  trail: 'ribbon' | 'sparks' | 'runes' | 'smoke';
  arc: number;
  curve: number;
  spiral?: { radius: number; turns: number };
  ease: 'linear' | 'accelerate' | 'decelerate';
  scale: number;
  travel: number;
  /** The projectile's own trail colour (the element, not the fire theme's magenta rune ribbon). */
  trailRamp?: RampRef;
}

/** Flight look per element: distinct silhouettes in the air. */
export const BOLTS: Readonly<Record<Element, BoltSpec>> = {
  fire: { model: 'orb', trail: 'ribbon', arc: 1.5, curve: 0.75, ease: 'accelerate', scale: 1.5, travel: 0.42, trailRamp: 'fire' },
  frost: { model: 'shard', trail: 'ribbon', arc: 0.45, curve: 0.2, ease: 'linear', scale: 1.5, travel: 0.3, trailRamp: 'ice' },
  lightning: { model: 'bolt', trail: 'sparks', arc: 0.2, curve: 0, ease: 'linear', scale: 0.85, travel: 0.12 },
  arcane: { model: 'orb', trail: 'runes', arc: 0.9, curve: 0.45, spiral: { radius: 0.2, turns: 1.5 }, ease: 'accelerate', scale: 1.15, travel: 0.4, trailRamp: 'arcane' },
  holy: { model: 'bolt', trail: 'ribbon', arc: 1.6, curve: 0, ease: 'accelerate', scale: 1.25, travel: 0.34, trailRamp: 'holy' },
  shadow: { model: 'skull', trail: 'smoke', arc: 0.85, curve: -0.9, ease: 'accelerate', scale: 1.35, travel: 0.46 },
  nature: { model: 'leaf', trail: 'ribbon', arc: 0.9, curve: 0.3, spiral: { radius: 0.32, turns: 2 }, ease: 'linear', scale: 1.45, travel: 0.42, trailRamp: 'nature' },
  physical: { model: 'arrow', trail: 'sparks', arc: 0.7, curve: 0, ease: 'linear', scale: 1.0, travel: 0.3 },
};

export interface BoltOpts {
  at: number;
  from?: Anchor;
  to?: Anchor;
  travel?: number;
  stagger?: number;
  scale?: number;
  /** Random target (TARGETING §6.3): a wobbling, seeking path. */
  random?: boolean;
  offset?: readonly [number, number, number];
  arc?: number;
  curve?: number;
  model?: BoltSpec['model'];
  trail?: BoltSpec['trail'];
  color?: ThemeColor;
  minTier?: 'medium' | 'high';
}

export function bolt(el: Element, o: BoltOpts): EffectLayer {
  const b = BOLTS[el];
  const to = o.to ?? 'allTargets';
  const s = (o.scale ?? 1) * b.scale;
  return {
    kind: 'projectile',
    at: o.at,
    from: o.from ?? 'source',
    to,
    travel: o.travel ?? b.travel,
    arc: o.arc ?? b.arc,
    curve: o.curve ?? (o.random ? 1.1 : b.curve),
    model: o.model ?? b.model,
    trail: o.trail ?? b.trail,
    ease: b.ease,
    scale: s,
    ...(o.random ? { spiral: { radius: 0.38, turns: 2.5 } } : b.spiral ? { spiral: b.spiral } : {}),
    ...(o.color ? { color: o.color } : {}),
    ...(b.trailRamp ? { trailRamp: b.trailRamp, trailWidth: 0.62 * s } : {}),
    ...(o.offset ? { offset: o.offset } : {}),
    ...(to === 'allTargets' ? { stagger: o.stagger ?? AREA_STAGGER } : {}),
    ...(o.minTier ? { minTier: o.minTier } : {}),
  };
}

/**
 * A bolt with presence: the element body plus a white-hot core riding the same path (same
 * arc / bend / ease / timing) that sheds the element's sparks (embers for fire) — the body's
 * thick element trail dominates, the core reads as the hot heart. Single-target flights.
 */
export function boltWithCore(el: Element, o: BoltOpts): Layers {
  const main = bolt(el, o);
  // A corkscrew path is seeded per flight: a core could drift off it, so spiralling bolts fly alone.
  if (main.kind !== 'projectile' || main.spiral) return [main];
  const scale = main.scale ?? 1;
  // The white-hot core rides medium+: on low its halo would sum with the body's into a wash.
  return [main, { ...main, model: 'orb', trail: 'sparks', scale: scale * 0.42, color: '#FFFBEA', trailRamp: BOLTS[el].trailRamp ?? 'element', trailWidth: 0.16 * scale, minTier: 'medium' }];
}

/** Release at the caster: light gathered in the hand snaps out as a small inked ray fan. */
export function launchFan(el: Element, at: number, on: Anchor = 'source'): Layers {
  const a = AFTER[el];
  return [
    // Medium+: on low the cast circle and the bolt's own head carry the launch (no glow wash at the hand).
    { kind: 'flash', at, on, offset: [0, 0.6, 0], style: 'rays', rays: 10, size: 0.85, duration: 0.14, color: a.fan, minTier: 'medium' },
    { kind: 'flash', at, on, offset: [0, 0.6, 0], style: 'starburst', size: 0.5, duration: 0.08, color: '#FFFBEA', minTier: 'medium' },
  ];
}

/**
 * The "dice" of a random target (TARGETING-PROPOSAL §6.3): golden hex sparks tumble around the
 * caster and a fast-spinning hex sigil rolls before the projectile leaves.
 */
export function dice(o: { on?: Anchor; at?: number; duration?: number } = {}): Layers {
  const on = o.on ?? 'source';
  const at = o.at ?? 0;
  const d = o.duration ?? 0.3;
  return [
    { kind: 'castCircle', at, on, duration: d + 0.15, scale: 0.55, style: 'hex', color: INK.gold, spin: 2.6 },
    { kind: 'burst', at, on, particles: 'hexShards', count: 10, shape: 'ring', radius: 0.75, direction: 'up', speed: 0.8, orbit: 7, gravity: -0.5, life: d + 0.15, color: INK.goldPale, colorEnd: INK.gold, size: 0.2 },
    { kind: 'burst', at: at + 0.06, on, particles: 'starMotes', count: 6, shape: 'sphere', radius: 0.6, direction: 'random', speed: 0.6, life: d, color: INK.white, size: 0.18, minTier: 'medium' },
    { kind: 'flash', at: at + d * 0.85, on, offset: [0, 0.35, 0], style: 'cross', size: 0.45, duration: 0.12, color: INK.gold },
  ];
}

/** Small lock-on ring at a randomly picked target right before the hit ("fate chose you"). */
export function fateMark(o: { at: number; on?: Anchor; stagger?: number; duration?: number }): Layers {
  const on = o.on ?? 'allTargets';
  return [
    {
      kind: 'castCircle',
      at: o.at,
      on,
      duration: o.duration ?? 0.4,
      scale: 0.6,
      style: 'hex',
      color: INK.gold,
      spin: -1.8,
      ...(on === 'allTargets' ? { stagger: o.stagger ?? AREA_STAGGER } : {}),
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────── support (benefit)

/** Gentle beneficial landing (heal, buff, shield given): rising motes + ribbon, no inked hit. */
export function bless(o: { at: number; on?: Anchor; stagger?: number; ramp?: 'heal' | 'shieldGold' | 'holy' | 'arcane' | 'nature' | 'teal' | 'frost' | 'element'; color?: ThemeColor; particles?: 'healCrosses' | 'starMotes' | 'glowMotes' | 'leaves' | 'snow' | 'feathers'; scale?: number; lite?: boolean }): Layers {
  const on = o.on ?? 'allTargets';
  const st = on === 'allTargets' ? { stagger: o.stagger ?? AREA_STAGGER } : {};
  const s = o.scale ?? 1;
  const color = o.color ?? 'highlight';
  return [
    { kind: 'flash', at: o.at, on, ...st, style: 'glow', size: 0.6 * s, duration: 0.25, color },
    { kind: 'burst', at: o.at, on, ...st, particles: o.particles ?? 'glowMotes', count: n(10, s), shape: 'token', direction: 'up', speed: 1.2, life: 0.9, color },
    { kind: 'ribbon', at: o.at - 0.12 > 0 ? o.at - 0.12 : 0, on, ...st, duration: 0.5, turns: 1.4, height: 1.3 * s, width: 0.18, ramp: o.ramp ?? 'element', runes: true, minTier: o.lite ? 'high' : 'medium' },
    { kind: 'light', at: o.at, on, ...st, duration: 0.45, radius: 0.9 * s, intensity: 0.45, color, minTier: 'high' },
  ];
}

/**
 * A beneficial transfer from the caster to every target: a soft glowing mote on a high, slow arc
 * (no starburst on arrival). `at` + travel = arrival.
 */
export function gift(el: Element, o: { at: number; travel?: number; from?: Anchor; to?: Anchor; random?: boolean; color?: ThemeColor; scale?: number; stagger?: number }): EffectLayer {
  const to = o.to ?? 'allTargets';
  return {
    kind: 'projectile',
    at: o.at,
    from: o.from ?? 'source',
    to,
    travel: o.travel ?? 0.38,
    arc: 1.4,
    curve: o.random ? 1.0 : 0.35,
    model: 'orb',
    trail: 'ribbon',
    ease: 'decelerate',
    scale: 0.55 * (o.scale ?? 1),
    trailWidth: 0.16,
    trailRamp: el === 'holy' ? 'holy' : el === 'nature' ? 'heal' : el === 'frost' ? 'ice' : el === 'arcane' ? 'arcane' : el === 'shadow' ? 'shadow' : el === 'fire' ? 'fire' : 'shieldGold',
    ...(o.random ? { spiral: { radius: 0.35, turns: 2.2 } } : {}),
    ...(o.color ? { color: o.color } : {}),
    ...(to === 'allTargets' ? { stagger: o.stagger ?? AREA_STAGGER } : {}),
  };
}

// ─────────────────────────────────────────────────────────────────────────── death

/**
 * Death core (see `unit.death`): glowing violet cracks, energy sucked in, then at 0.3 (the
 * board's `crackFor`, when the runtime bursts the token on `unit.die`) an inked violet star,
 * stone chips, element embers and a rising soul wisp.
 */
export function deathCore(): Layers {
  const st = { stagger: 0.06 };
  return [
    // Cracks in the unit's element colour race across the art (the board's ghost token keeps its
    // art while it cracks for `crackFor` 0.3 s), energy is sucked in...
    { kind: 'decal', at: 0, on: 'allTargets', decal: 'crack', size: 1.0, fadeAfter: 0.8, color: 'core', ...st },
    { kind: 'burst', at: 0.02, on: 'allTargets', particles: 'lightningSparks', count: 9, shape: 'token', radius: 0.55, direction: 'random', speed: 0.6, life: 0.16, color: 'highlight', emitFor: 0.22, ...st },
    { kind: 'burst', at: 0, on: 'allTargets', particles: 'glowMotes', count: 12, shape: 'ring', radius: 1.0, direction: 'inward', attract: 0.9, speed: 1.6, life: 0.3, color: 'core', emitFor: 0.12, ...st },
    { kind: 'light', at: 0, on: 'allTargets', duration: 0.5, radius: 1.0, intensity: 0.45, color: 'core', ...st, minTier: 'medium' },
    // ...one white frame, then the token bursts (the runtime's art shatter on `unit.die`)...
    { kind: 'flash', at: 0.27, on: 'allTargets', style: 'starburst', size: 0.95, duration: 0.06, color: '#FFFBEA', ...st },
    { kind: 'flash', at: 0.3, on: 'allTargets', style: 'starburst', size: 1.25, duration: 0.16, color: 'accent', ...st },
    // Reference shatter: big dark stone slabs and a few gold rim fragments tumble out and settle.
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'rocks', count: 6, shape: 'token', direction: 'radial', speed: 3.2, gravity: 7, size: 0.38, color: '#4E5278', ...st },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'rocks', count: 3, shape: 'token', direction: 'radial', speed: 2.6, gravity: 9, drag: 1.5, life: 1.1, size: 0.3, color: '#C9A24A', ...st },
    { kind: 'burst', at: 0.3, on: 'allTargets', particles: 'lightningSparks', count: 6, shape: 'token', radius: 0.9, direction: 'random', life: 0.26, color: 'highlight', ...st },
    { kind: 'shockwave', at: 0.3, on: 'allTargets', radius: 1.4, duration: 0.35, thickness: 0.12, color: '#8A7F9E', ...st, minTier: 'medium' },
    { kind: 'burst', at: 0.32, on: 'allTargets', particles: 'dust', count: 8, shape: 'ring', radius: 0.6, direction: 'radial', speed: 2.2, life: 0.7, color: '#6E6680', colorEnd: '#3E3A4E', ...st, minTier: 'medium' },
    // ...and the soul wisp rises, curls once and fades.
    { kind: 'ribbon', at: 0.34, on: 'allTargets', duration: 0.6, turns: 1.2, height: 2.4, radius: 0.22, width: 0.12, ramp: 'arcane', runes: false, ...st, minTier: 'medium' },
    { kind: 'burst', at: 0.36, on: 'allTargets', particles: 'glowMotes', count: 7, shape: 'token', direction: 'up', speed: 1.4, gravity: -1.6, life: 0.9, color: INK.violet, ...st },
  ];
}

/** Sound ids of an element's spell (SOUND_IDS: physical only has `.cast`). */
export function spellSound(el: Element, kind: 'cast' | 'impact' | 'aoe' | 'travel'): string {
  // Physical has only a cast sound; its hits are the semantic impact sounds (audio owns them).
  if (el === 'physical') return kind === 'cast' ? 'spell.physical.cast' : '';
  return `spell.${el}.${kind}`;
}

// ─────────────────────────────────────────────────────────────────────────── targeting

/** Restricts layers to plays whose targets were `chosen` or picked at `random`. */
export function inMode(mode: VfxTargetMode, layers: readonly EffectLayer[]): Layers {
  return layers.map((l) => ({ ...l, mode }));
}

/**
 * TARGETING §6.3: random and chosen targets must look different. One effect serves both (same
 * flight, same `impactAt`, so the director's timing holds); the difference is additive, so a
 * play without a mode (it fires both) still reads:
 * - random: the gold hex "dice" spins at the caster through the whole flight and a gold lock-on
 *   ring turns under each target until the hit lands;
 * - chosen: a crisp ring in the caster's side colour snaps onto each target as the shot leaves.
 */
export function aimSignature(o: { impactAt: number; source?: Anchor }): Layers {
  return [
    ...inMode('random', [...dice({ on: o.source ?? 'source', duration: Math.max(0.28, o.impactAt - 0.1) }), ...fateMark({ at: 0.04, duration: Math.max(0.3, o.impactAt + 0.02) })]),
    ...inMode('chosen', [{ kind: 'flash', at: 0.06, on: 'allTargets', style: 'ring', size: 0.52, duration: 0.14, color: 'side', stagger: AREA_STAGGER }]),
  ];
}
