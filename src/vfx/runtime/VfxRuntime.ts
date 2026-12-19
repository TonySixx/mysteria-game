import { Color, Group, Quaternion, Vector3, type Camera, type Object3D } from 'three';
import { log } from '../../core/log';
import type { EntityRef } from '../../domain/entities';
import { entityKey } from '../../domain/entities';
import type { Element, Side } from '../../domain/types';
import { customLayers } from '../custom';
import { pieceTilt, rowScale, unitPosition, type LayoutProfile } from '../../scene/layout/boardLayout';
import { FLASH_LIMITS, getEffect, MAX_LAYERS } from '../registry';
import { ELEMENT_THEMES, SIDE_COLORS, SIDE_COLORS_COLOR_BLIND, resolveThemeColor, type ElementTheme } from '../themes';
import type { Anchor, EffectDescriptor, EffectId, EffectLayer, ThemeColor, VfxOutcome, VfxTargetMode } from '../types';
import { AnchorResolver, ENTITY_HIT_HEIGHT, GROUND_Y } from './core/anchors';
import { linearColor } from './core/colors';
import { normalize } from './core/math';
import { SeededRng } from './core/random';
import { Beams } from './controllers/Beams';
import { Projectiles, type ProjectileLanding } from './controllers/Projectiles';
import { Ribbons } from './controllers/Ribbons';
import { TimedQuads } from './controllers/TimedQuads';
import { AimRibbon } from './aim/AimRibbon';
import { GlowCards } from './glow/GlowCards';
import { NumberSystem, type NumberKind, type NumberVariant } from './numbers/NumberSystem';
import { emitParticles, type EmitContext, type EmitRequest } from './particles/emit';
import { ParticleSystem } from './particles/ParticleSystem';
import { QuadPool, type QuadItem, type QuadMode } from './systems/QuadPool';
import { StripPool } from './systems/StripPool';
import { ShatterSystem, type ArtHandle, type ArtProvider } from './shatter/ShatterSystem';
import { RAMP } from './textures/atlasLayout';
import type { VfxTextures } from './textures/vfxTextures';

export type VfxTier = 'low' | 'medium' | 'high';

/** What the runtime asks of its host (match scene, gallery, menus). All optional. */
export interface VfxHost {
  /** Camera shake (the match emits a `camera.shake` cue that CameraRig plays). */
  shake?(level: 'light' | 'medium' | 'heavy'): void;
  /** Freeze-frame in real milliseconds (`GameClock.hitStop`). */
  hitStop?(ms: number): void;
  slowMotion?(ms: number): void;
  /** One-shot sound (WP-AUDIO ids, e.g. `spell.fire.impact`); `at` positions / pans it. */
  sound?(id: string, at: EntityRef | null): void;
  /**
   * A looping sound starts (`key` pairs it with `loopStop`): its pan glides `from` → `to` over
   * `travel` game seconds (projectile flights), or stays at `from` (looping effects).
   */
  loopStart?(key: string, id: string, from: EntityRef | null, to: EntityRef | null, travel: number): void;
  loopStop?(key: string, fadeMs: number): void;
  /** A persistent overlay owned by the board changes (shield bubble pops, frost shell grows…). */
  overlay?(target: EntityRef, overlay: OverlayKind, action: OverlayAction): void;
}

export type OverlayKind = Extract<EffectLayer, { kind: 'overlay' }>['overlay'];
export type OverlayAction = Extract<EffectLayer, { kind: 'overlay' }>['action'];

export interface VfxSettings {
  tier: VfxTier;
  /** Live particle budget (tier: 1500 / 4000 / 10000). */
  particleBudget: number;
  /** Concurrent effects before old tails are dropped (tier: 8 / 16 / 32). */
  maxEffects: number;
  reducedMotion: boolean;
  colorBlind: boolean;
}

export interface PlayRequest {
  effect: EffectId | EffectDescriptor;
  source?: EntityRef | null;
  targets?: readonly EntityRef[];
  /** Fixed points when there is no entity (world-anchored effects, projectile landings). */
  sourcePoint?: Vector3 | null;
  targetPoint?: Vector3 | null;
  element?: Element;
  /** Director playback rate (1 = normal, 2 = double speed). */
  rate?: number;
  /** Side of the caster (ownership colour); defaults to the source's side. */
  side?: Side;
  /** Flight direction for `forward`/`backward` emitters (projectile landings). */
  direction?: Vector3 | null;
  /** Deterministic seed (gallery); default: next of the runtime's sequence. */
  seed?: number;
  /** No sounds (the director is racing through a backlog: `meta.catchUp`). */
  silent?: boolean;
  /** What happened to each target (parallel to `targets`): drives `when` layers. */
  outcomes?: readonly VfxOutcome[] | null;
  /** How the targets were picked: drives `mode` layers. */
  targetMode?: VfxTargetMode | null;
  /**
   * Last board slots of named units that already left the board (`meta.ghosts`): an entity
   * without an anchor is placed there before falling back to its hero.
   */
  ghosts?: Readonly<Record<string, GhostSlot>> | null;
}

/** Where a unit stood when it left the board (`CueMeta.ghosts`). */
export interface GhostSlot {
  side: Side;
  index: number;
  count: number;
}

type Layer<K extends EffectLayer['kind']> = Extract<EffectLayer, { kind: K }>;

const MAX_TARGETS = 16;
/** Aim ribbons shown at once (`aim.show`). */
const AIM_RIBBONS = 3;
/** Gold for targets picked by chance (`aim.show` style `random`). */
const AIM_RANDOM_COLOR = '#FFC93C';

/** One running `aim.show`: the ribbon, its ends (they follow the anchors) and its head glow. */
interface AimSlot {
  ribbon: AimRibbon;
  active: boolean;
  age: number;
  duration: number;
  rate: number;
  from: Slot;
  to: Slot;
  head: QuadItem | null;
  color: Color;
  /** Spawn order: newer ribbons draw over older ones where they cross. */
  seq: number;
}

/** Render order of the aim ribbons (above the halo band, below effects); + 0.01 per newer ribbon. */
const AIM_ORDER = 49;

/** Travel loops one play may run at once, and the runtime-wide number of running travel loops. */
const MAX_TRAVEL_SOUNDS = 3;
/** Longest step `update` takes (s): longer gaps are not fast-forwarded. */
const MAX_STEP = 0.1;
const TRAVEL_LOOPS = 8;
interface TravelLoop {
  key: string | null;
  until: number;
}
/** Impact sounds one play may emit for staggered targets, and their minimum spacing (s). */
const MAX_IMPACT_SOUNDS = 4;
const IMPACT_SOUND_SPACING = 0.08;
/** Pending token bursts: a full board wipe is 7 + 7 units, plus a margin. */
const SHATTER_RECORDS = 16;
/** Instance slots only nested plays (projectile landings, composed effects) may take. */
const NEST_RESERVE = 4;
/** Emergency growth of the instance pool (× tier size) before a play is refused. */
const OVERFLOW_FACTOR = 2;
/** Build-up layers a lean (over-budget) instance skips before its impact. */
const LEAN_SKIP: ReadonlySet<EffectLayer['kind']> = new Set<EffectLayer['kind']>(['castCircle', 'ribbon', 'godRays', 'column', 'light', 'burst', 'decal']);
/** Damage / heal numbers pop this long after the impact frame (scaled s): the peak reads first. */
const NUMBER_DELAY = 0.09;
/** Camera-space offset of a damage / heal number from the hit point: up and to the side (world units). */
const NUMBER_SIDE = 0.45;
const NUMBER_UP = 0.55;
/** Pending (delayed) numbers held at once; overflow pops immediately. */
const NUMBER_QUEUE = 32;
/** Normalised-device limits a number's point is kept inside (table edges, heroes at the top edge). */
const NUMBER_NDC_X = 0.86;
const NUMBER_NDC_TOP = 0.74;

interface PendingNumber {
  active: boolean;
  at: number;
  point: Vector3;
  value: number;
  kind: NumberKind;
  rate: number;
  key: string;
}

/** Seconds a `unit.die` is remembered so a `shatter` layer of the same death does not burst twice. */
const DIED_MEMORY = 1.5;
const MAX_DEPTH = 4;
const TIER_RANK: Record<VfxTier, number> = { low: 0, medium: 1, high: 2 };
const TIER_COUNT: Record<VfxTier, number> = { low: 0.55, medium: 0.8, high: 1 };
const POOLS: Record<VfxTier, { quads: number; strips: number; projectiles: number; beams: number; ribbons: number; instances: number }> = {
  low: { quads: 64, strips: 24, projectiles: 16, beams: 8, ribbons: 8, instances: 24 },
  medium: { quads: 144, strips: 40, projectiles: 24, beams: 12, ribbons: 12, instances: 40 },
  high: { quads: 176, strips: 64, projectiles: 40, beams: 20, ribbons: 16, instances: 64 },
};

/**
 * Emissive multipliers (A10: bloom threshold ≥ 1). Bodies are painted at ≤ 1 by the shaders
 * (`bounded()`), so these only drive the small hot cores that bloom.
 */
const easeOutQuad = (x: number): number => 1 - (1 - x) * (1 - x);
const X_AXIS = new Vector3(1, 0, 0);

const GLOW = { flash: 1.8, ring: 1.8, sigil: 2.0, decal: 1.5, column: 1.6, godRays: 1.3, light: 1.0, beam: 2.1, ribbon: 1.7 } as const;

/**
 * Readability limits (owner review: a hit must read as a SHAPE around the hit point; tokens and
 * numbers stay legible through any effect). Enforced here whatever a descriptor asks for.
 */
export const VFX_LIMITS = {
  /** Light (glow / ring) flash radius in world units; inked shapes: `FLASH_LIMITS.inkedRadius`. */
  flashRadius: FLASH_LIMITS.lightRadius,
  /** Longest flash; its hot (additive) part fades within ~0.1 s in the shaders. */
  flashDuration: 0.45,
  /** God-ray radius (legendary summons, big reveals). */
  godRaysRadius: 2.6,
  /** Light-pool radius on the stone. */
  lightRadius: 1.8,
  /** Column radius (heals, summons). */
  columnRadius: 0.8,
  /** A second flash within this distance and time of another one is drawn at `stackOpacity`. */
  stackDistance: 0.7,
  stackWindow: 0.12,
  stackOpacity: 0.45,
} as const;
const RECENT_FLASHES = 16;

interface Slot {
  ref: EntityRef | null;
  key: string | null;
  kind: EntityRef['kind'];
  side: Side | null;
  point: Vector3;
  hasPoint: boolean;
  /** Caster's hero key for a `card` ref (spells: the card has no anchor until the board registers one). */
  heroKey: string | null;
  /** Key / kind the last anchor lookup used (the card's own, or its hero's). */
  useKey: string | null;
  useKind: EntityRef['kind'];
  /** Outcome of this target (`fx.effect.outcomes`), null when unknown. */
  outcome: VfxOutcome | null;
  /** Its last board slot when it already left the board (`meta.ghosts`). */
  ghost: GhostSlot | null;
}

interface Instance {
  id: number;
  active: boolean;
  effect: EffectDescriptor | null;
  theme: ElementTheme;
  element: Element;
  age: number;
  rate: number;
  depth: number;
  rng: SeededRng;
  ctx: EmitContext;
  source: Slot;
  targets: Slot[];
  targetCount: number;
  dir: Vector3;
  fired: Uint8Array;
  startSound: boolean;
  impactSound: boolean;
  /** Order of creation (oldest tail is dropped first when over budget). */
  serial: number;
  hasOutcomes: boolean;
  targetMode: VfxTargetMode | null;
  /** Started over the effect budget: cosmetic build-up layers are skipped, impacts still play. */
  lean: boolean;
  silent: boolean;
  /** Impact sounds emitted this period, and the age of the last one (staggered targets). */
  impactSounds: number;
  lastImpactSound: number;
  /** Key of the running loop sound, null when none. */
  loopKey: string | null;
  /** Travel loops started by this play. */
  travelSounds: number;
}

/** A token burst waiting for its time (`unit.die` + crack, or the `shatter` layer's fallback). */
interface ShatterRecord {
  active: boolean;
  key: string | null;
  at: number;
  point: Vector3;
  rate: number;
  fallback: boolean;
  art: ArtHandle | null;
}

function newInstance(): Instance {
  const rng = new SeededRng();
  return {
    id: 0,
    active: false,
    effect: null,
    theme: ELEMENT_THEMES.arcane,
    element: 'arcane',
    age: 0,
    rate: 1,
    depth: 0,
    rng,
    ctx: { rng, theme: ELEMENT_THEMES.arcane, sideColor: SIDE_COLORS.self, rate: 1, countScale: 1 },
    source: newSlot(),
    targets: Array.from({ length: MAX_TARGETS }, newSlot),
    targetCount: 0,
    dir: new Vector3(0, 0, -1),
    fired: new Uint8Array(MAX_LAYERS),
    startSound: false,
    impactSound: false,
    serial: 0,
    hasOutcomes: false,
    targetMode: null,
    lean: false,
    silent: false,
    impactSounds: 0,
    lastImpactSound: 0,
    loopKey: null,
    travelSounds: 0,
  };
}

/** A unit's last board slot (`meta.ghosts`): the per-side row layout, token top scaled for crowded rows. */
function ghostPoint(ghost: GhostSlot, ground: boolean, out: Vector3): Vector3 {
  const [x, , z] = unitPosition(ghost.side, ghost.index, ghost.count);
  return out.set(x, ground ? GROUND_Y : ENTITY_HIT_HEIGHT.unit * rowScale(ghost.count), z);
}

const newSlot = (): Slot => ({ ref: null, key: null, kind: 'unit', side: null, point: new Vector3(), hasPoint: false, heroKey: null, useKey: null, useKind: 'unit', outcome: null, ghost: null });
const HERO_KEYS: Record<Side, string> = { self: 'hero:self', opponent: 'hero:opponent' };

function setSlot(slot: Slot, ref: EntityRef | null, point: Vector3 | null | undefined, outcome: VfxOutcome | null = null, ghosts: PlayRequest['ghosts'] = null): void {
  slot.ref = ref;
  slot.key = ref ? entityKey(ref) : null;
  slot.kind = ref ? ref.kind : 'unit';
  slot.side = ref ? ref.side : null;
  slot.hasPoint = Boolean(point);
  if (point) slot.point.copy(point);
  slot.heroKey = ref && ref.kind === 'card' ? HERO_KEYS[ref.side] : null;
  slot.useKey = slot.key;
  slot.useKind = slot.kind;
  slot.outcome = outcome;
  slot.ghost = ref && 'id' in ref && ghosts ? (ghosts[ref.id] ?? null) : null;
}

/**
 * The VFX runtime: plays `EffectDescriptor`s from cues with pooled GPU primitives. Everything is
 * preallocated per tier — particles (one instanced draw), effect quads, strips, projectiles,
 * beams, ribbons and effect instances — so a running match allocates nothing per frame.
 *
 * One effect instance handles any number of targets (`allTargets` layers fan out with
 * `stagger`), so an area spell presented as ONE beat with per-target sub-cues stays one
 * instance with cheap per-target layer firings (A6).
 */
export class VfxRuntime {
  readonly group = new Group();
  readonly anchors: AnchorResolver;
  readonly particles: ParticleSystem;
  readonly quads: QuadPool;
  readonly strips: StripPool;
  readonly timed: TimedQuads;
  readonly projectiles: Projectiles;
  readonly beams: Beams;
  readonly ribbons: Ribbons;
  readonly numbers: NumberSystem;
  /** Bloom stand-in halos (used while `setBloom(false)`). */
  readonly glow: GlowCards;
  private readonly aims: AimSlot[] = [];
  private aimSeq = 0;
  /** Board tokens lean toward the camera (pieceTilt); shattered tokens burst from that pose. */
  private readonly tokenTilt = new Quaternion();
  private tokenLift = 0;
  private readonly tiltAt = new Vector3();
  private readonly aimOwner = { stolen: (item: QuadItem) => this.aimQuadStolen(item) };
  private bloom = true;

  private settings: VfxSettings;
  private camera: Camera | null = null;
  /** Damage / heal numbers waiting for their beat (`NUMBER_DELAY`); preallocated. */
  private readonly pendingNumbers: PendingNumber[] = Array.from({ length: NUMBER_QUEUE }, () => ({ active: false, at: 0, point: new Vector3(), value: 0, kind: 'damage' as NumberKind, rate: 1, key: '' }));
  /** Last number side per target (second number within 0.35 s takes the other side). */
  private readonly numberSides = new Map<string, { time: number; side: number }>();
  private readonly numberUp = new Vector3();
  private readonly numberBase = new Vector3();
  private viewportW = 1920;
  private viewportH = 1080;
  private readonly instances: Instance[] = [];
  private poolSize = 0;
  /** Instances whose `step()` is on the stack (never evicted: H1). */
  private readonly stepping: Instance[] = [];
  /** Set by `allocate()`: the new instance is over the effect budget. */
  private allocLean = false;
  private time = 0;
  private readonly travelLoops: TravelLoop[] = Array.from({ length: TRAVEL_LOOPS }, () => ({ key: null, until: 0 }));
  private serial = 0;
  private seedSeq = 1;
  private readonly tmpA = new Vector3();
  private readonly tmpB = new Vector3();
  private readonly tmpC = new Vector3();
  private readonly tmpColor = new Color();
  private readonly req: EmitRequest = { preset: 'sparks', count: 1 };
  private readonly forward = new Vector3();
  private readonly refs: { source: EntityRef | null; target: EntityRef | null } = { source: null, target: null };
  private readonly burstCtx: EmitContext = { rng: new SeededRng(), theme: ELEMENT_THEMES.arcane, sideColor: SIDE_COLORS.self, rate: 1, countScale: 1 };
  /** Scheduled token bursts (the `shatter` layer waits for `unit.die`). */
  private readonly shatters: ShatterRecord[] = [];
  private artProvider: ArtProvider | null = null;
  private overlayHandler: VfxHost['overlay'] | null = null;
  /** Units whose real `unit.die` burst is done or scheduled (key → runtime time): the `shatter` layer's fallback skips them. */
  private readonly diedAt = new Map<string, number>();
  /** Recent flashes (x, z, time) for the same-point stacking limit. */
  private readonly flashes = new Float32Array(RECENT_FLASHES * 3).fill(-1e6);
  /** Effect instance (serial) of each recent flash: one hit's own layers do not dim each other. */
  private readonly flashSerials = new Float64Array(RECENT_FLASHES).fill(-1);
  /** Set by `flashStack`: any recent flash (from any effect) on this point — low tier's glow card is drawn once per hit. */
  private flashHaloStacked = false;
  private flashCursor = 0;
  readonly shards: ShatterSystem;

  constructor(
    textures: VfxTextures,
    settings: VfxSettings,
    private readonly host: VfxHost = {},
    anchors?: AnchorResolver,
  ) {
    this.settings = { ...settings };
    this.anchors = anchors ?? new AnchorResolver();
    const pools = POOLS[settings.tier];
    this.group.name = 'vfx.runtime';
    this.particles = new ParticleSystem(settings.particleBudget, textures);
    this.quads = new QuadPool(pools.quads, textures);
    this.strips = new StripPool(pools.strips, textures);
    this.timed = new TimedQuads(this.quads, this.anchors, pools.quads);
    this.projectiles = new Projectiles(this.quads, this.strips, this.particles, pools.projectiles, (landing) => this.land(landing));
    this.beams = new Beams(this.strips, pools.beams);
    this.ribbons = new Ribbons(this.strips, this.particles, this.anchors, pools.ribbons);
    this.numbers = new NumberSystem();
    this.glow = new GlowCards(TIER_RANK[settings.tier] === 0 ? 24 : 32);
    this.group.add(this.quads.group, this.strips.group, this.particles.mesh, this.numbers.mesh, this.glow.mesh);
    for (let i = 0; i < AIM_RIBBONS; i += 1) {
      const ribbon = new AimRibbon(textures.sprites);
      ribbon.mesh.visible = false;
      this.group.add(ribbon.mesh);
      this.aims.push({ ribbon, active: false, age: 0, duration: 1, rate: 1, from: newSlot(), to: newSlot(), head: null, color: new Color(), seq: 0 });
    }
    this.setLayoutProfile('landscape');
    for (let i = 0; i < SHATTER_RECORDS; i += 1) this.shatters.push({ active: false, key: null, at: 0, point: new Vector3(), rate: 1, fallback: false, art: null });
    this.shards = new ShatterSystem(TIER_RANK[settings.tier] === 0 ? 4 : 6);
    this.group.add(this.shards.group);
    this.poolSize = pools.instances;
    for (let i = 0; i < pools.instances; i += 1) this.instances.push(newInstance());
  }

  /**
   * Is screen-space bloom running? Without it (low tier) impacts and shatters get glow cards, the
   * cheap stand-in for the bloom halo (review M5).
   */
  setBloom(active: boolean): void {
    this.bloom = active;
  }

  setCamera(camera: Camera | null): void {
    this.camera = camera;
  }

  /** Canvas size in CSS pixels (numbers are sized in screen pixels). */
  setViewport(width: number, height: number): void {
    this.viewportW = width;
    this.viewportH = height;
  }

  /** Floating combat number over an entity (`number.float`). */
  number(target: EntityRef, value: number, kind: NumberKind, rate = 1, variant?: NumberVariant, ghosts?: PlayRequest['ghosts']): void {
    // A hit of 0 (absorbed by a divine shield, or no damage) shows no number: the pop is the feedback.
    if (variant !== 'miss' && Math.round(Math.abs(value)) === 0) return;
    const key = entityKey(target);
    const ghost = 'id' in target && ghosts ? ghosts[target.id] : undefined;
    if (ghost && !this.anchors.hit(key, target.kind, this.tmpA)) {
      // The unit already left the board (killed by this hit): its last slot.
      ghostPoint(ghost, false, this.tmpA);
    } else if (!this.anchors.hit(key, target.kind, this.tmpA)) {
      if (import.meta.env.DEV) log.warnOnce('vfx', `anchor:${key}`, `no anchor for ${key}: number skipped`);
      return;
    }
    if (variant === 'miss' || (kind !== 'damage' && kind !== 'heal')) {
      this.tmpA.y += 0.35;
      this.numbers.spawn(this.tmpA, value, kind, rate, key, variant);
      return;
    }
    // Damage / heal: up and to the side of the burst, a beat after the impact frame.
    this.placeNumber(this.tmpA, key);
    const slot = this.pendingNumbers.find((p) => !p.active);
    if (!slot) {
      this.numbers.spawn(this.tmpA, value, kind, rate, key, variant);
      return;
    }
    slot.active = true;
    slot.at = this.time + NUMBER_DELAY / Math.max(0.25, rate);
    slot.point.copy(this.tmpA);
    slot.value = value;
    slot.kind = kind;
    slot.rate = rate;
    slot.key = key;
  }

  /**
   * Offsets a damage / heal number's point up and to the side in camera space (above-left, the
   * reference "−6"); a second number on the same target within 0.35 s takes the other side.
   * Flips the side at the table edges and drops the lift for heroes at the top edge so the
   * number stays inside the frame. Without a camera (tests, headless) the offset is in world x/y.
   */
  private placeNumber(point: Vector3, key: string): void {
    const recent = this.numberSides.get(key);
    const second = recent !== undefined && this.time - recent.time < 0.35;
    const side = second ? -recent.side : -1;
    this.numberSides.set(key, { time: this.time, side });
    if (this.numberSides.size > 32) {
      for (const [k, v] of this.numberSides) if (this.time - v.time >= 0.35) this.numberSides.delete(k);
    }
    const cam = this.camera;
    if (!cam) {
      point.x += side * NUMBER_SIDE;
      point.y += NUMBER_UP;
      return;
    }
    const right = this.tmpB.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = this.numberUp.setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    this.numberBase.copy(point);
    let dx = side * NUMBER_SIDE;
    let dy = NUMBER_UP;
    for (let pass = 0; pass < 2; pass += 1) {
      point.copy(this.numberBase).addScaledVector(right, dx).addScaledVector(up, dy);
      this.tmpC.copy(point).project(cam);
      let moved = false;
      if (Math.abs(this.tmpC.x) > NUMBER_NDC_X && Math.sign(this.tmpC.x) === Math.sign(dx)) {
        dx = -dx;
        moved = true;
      }
      if (this.tmpC.y > NUMBER_NDC_TOP && dy > 0) {
        dy = 0;
        moved = true;
      }
      if (!moved) return;
    }
    point.copy(this.numberBase).addScaledVector(right, dx).addScaledVector(up, dy);
  }

  /** Pops delayed numbers whose beat has come. */
  private updateNumbers(): void {
    for (const p of this.pendingNumbers) {
      if (!p.active || this.time < p.at) continue;
      p.active = false;
      this.numbers.spawn(p.point, p.value, p.kind, p.rate, p.key);
    }
  }

  /** Floating number at a world point. */
  numberAt(point: Vector3, value: number, kind: NumberKind, rate = 1): void {
    this.numbers.spawn(point, value, kind, rate);
  }

  /** Budget / accessibility changes. Particle budget reallocates (drops what is in flight). */
  configure(next: Partial<VfxSettings>): void {
    this.settings = { ...this.settings, ...next };
    if (next.particleBudget !== undefined) this.particles.setCapacity(next.particleBudget);
  }

  get config(): Readonly<VfxSettings> {
    return this.settings;
  }

  /** Plays an effect. Returns the instance id (0 when unknown or dropped). */
  play(request: PlayRequest, depth = 0): number {
    const effect = typeof request.effect === 'string' ? getEffect(request.effect) : request.effect;
    if (!effect) {
      log.warnOnce('vfx', String(request.effect), `unknown effect ${String(request.effect)}`);
      return 0;
    }
    if (depth > MAX_DEPTH) return 0;
    if (effect.layers.length > MAX_LAYERS) log.warnOnce('vfx', `layers:${effect.id}`, `${effect.id} has ${effect.layers.length} layers; only the first ${MAX_LAYERS} play`);
    const inst = this.allocate(depth > 0);
    if (!inst) {
      log.warnOnce('vfx', 'pool-full', `instance pool exhausted (${this.instances.length}): ${effect.id} dropped`);
      return 0;
    }
    inst.lean = this.allocLean;
    this.serial += 1;
    inst.id = this.serial;
    inst.serial = this.serial;
    inst.active = true;
    inst.effect = effect;
    inst.element = request.element ?? effect.element;
    inst.theme = ELEMENT_THEMES[inst.element] ?? ELEMENT_THEMES.arcane;
    inst.age = 0;
    const rate = request.rate ?? 1;
    inst.rate = Number.isFinite(rate) && rate > 0 ? Math.max(0.05, rate) : 1;
    inst.depth = depth;
    inst.rng.seed(request.seed ?? Math.imul(this.seedSeq++, 0x9e3779b1));
    inst.startSound = false;
    inst.impactSound = false;
    inst.silent = request.silent === true;
    inst.impactSounds = 0;
    inst.lastImpactSound = -1;
    inst.loopKey = null;
    inst.travelSounds = 0;
    inst.fired.fill(0);
    setSlot(inst.source, request.source ?? null, request.sourcePoint, null, request.ghosts);
    const targets = request.targets ?? [];
    const outcomes = request.outcomes ?? null;
    inst.hasOutcomes = Boolean(outcomes && outcomes.length > 0);
    inst.targetMode = request.targetMode ?? null;
    inst.targetCount = 0;
    for (let i = 0; i < targets.length && i < MAX_TARGETS; i += 1) {
      setSlot(inst.targets[i], targets[i], i === 0 ? request.targetPoint : null, outcomes?.[i] ?? null, request.ghosts);
      inst.targetCount += 1;
    }
    if (inst.targetCount === 0 && request.targetPoint) {
      setSlot(inst.targets[0], null, request.targetPoint);
      inst.targetCount = 1;
    }
    const side = request.side ?? inst.source.side ?? 'self';
    const sides = this.settings.colorBlind ? SIDE_COLORS_COLOR_BLIND : SIDE_COLORS;
    inst.ctx.theme = inst.theme;
    inst.ctx.sideColor = sides[side];
    inst.ctx.rate = inst.rate;
    inst.ctx.countScale = TIER_COUNT[this.settings.tier] * (this.settings.reducedMotion ? 0.3 : 1);
    // Flight direction for forward/backward emitters.
    if (request.direction) inst.dir.copy(request.direction);
    else if (this.slotPoint(inst.source, this.tmpA, false) && inst.targetCount > 0 && this.slotPoint(inst.targets[0], this.tmpB, false)) {
      inst.dir.subVectors(this.tmpB, this.tmpA);
      if (normalize(inst.dir) < 1e-4) inst.dir.set(0, 0, -1);
    } else inst.dir.set(0, 0, side === 'self' ? -1 : 1);
    // Layers at t = 0 fire now so a hit-stopped first frame already shows the cast.
    this.step(inst, 0);
    return inst.id;
  }

  /**
   * `aim.show`: where an effect goes before it lands. A rune ribbon arcs from `from` (a card
   * resolves to its hero) to `to`, draws in over the first ~0.25 s with a hot head, holds, and
   * clears from the caster end over the last 40 % of `duration`; a sigil marks the target.
   * Side colour (teal mine, magenta theirs), gold when the target was picked at random.
   */
  aim(from: EntityRef, to: EntityRef, duration: number, style: 'chosen' | 'random', rate = 1): void {
    let slot: AimSlot | null = null;
    for (const a of this.aims) if (!a.active && !slot) slot = a;
    if (!slot) {
      slot = this.aims[0];
      for (const a of this.aims) if (a.age / a.duration > slot.age / slot.duration) slot = a;
      this.endAim(slot);
    }
    setSlot(slot.from, from, null);
    setSlot(slot.to, to, null);
    if (!this.slotPoint(slot.from, this.tmpA, false) || !this.slotPoint(slot.to, this.tmpB, false)) return;
    const sides = this.settings.colorBlind ? SIDE_COLORS_COLOR_BLIND : SIDE_COLORS;
    slot.color.copy(linearColor(style === 'random' ? AIM_RANDOM_COLOR : sides[from.side]));
    slot.active = true;
    slot.seq = ++this.aimSeq;
    this.orderAims();
    slot.age = 0;
    slot.duration = Math.max(0.3, Number.isFinite(duration) ? duration : 1);
    slot.rate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    const r = slot.ribbon;
    r.setColor(slot.color);
    r.setPath(this.tmpA, this.tmpB);
    r.setDraw(0, 0);
    r.mesh.visible = true;
    const head = this.quads.acquire('glow', 'billboard', 52);
    if (head) {
      head.owner = this.aimOwner;
      head.u.uSize.value.set(0.42, 0.42);
      head.u.uColor.value.copy(slot.color).multiplyScalar(GLOW.flash);
      head.u.uP.value = 0;
      head.u.uAge.value = 0;
      head.u.uRampRow.value = RAMP.linear;
      r.pointAt(head.u.uCenter.value, 0);
    }
    slot.head = head;
    // The target's sigil for the whole aim.
    const ring = this.quads.acquire('sigil', 'ground', 20);
    if (ring && this.slotPoint(slot.to, this.tmpC, true)) {
      const rr = slot.to.useKind === 'hero' ? 1.85 : 1.3;
      ring.u.uRampRow.value = RAMP.linear;
      ring.u.uCenter.value.copy(this.tmpC);
      ring.u.uSize.value.set(rr, rr);
      ring.u.uParams.value.set(style === 'random' ? 0.6 : 0.25, style === 'random' ? 3 : 0, 0, 0);
      ring.u.uColor.value.copy(slot.color).multiplyScalar(GLOW.sigil);
      this.timed.start(ring, slot.duration, slot.rate, { followKey: slot.to.useKey ?? undefined, followKind: slot.to.useKind, ground: true });
    } else if (ring) this.quads.release(ring);
  }

  /** Newer ribbons over older ones, stable while they live (ranks among the live ones). */
  private orderAims(): void {
    for (const a of this.aims) {
      if (!a.active) continue;
      let rank = 0;
      for (const b of this.aims) if (b.active && b.seq < a.seq) rank += 1;
      a.ribbon.mesh.renderOrder = AIM_ORDER + rank * 0.01;
    }
  }

  /**
   * Screen profile of the canvas (`useLayoutProfile()` of the mounting scene): portrait phones
   * tilt tokens half as much, and the shatter bursts from the token's pose.
   */
  setLayoutProfile(profile: LayoutProfile): void {
    const tilt = pieceTilt('token', 'self', profile);
    this.tokenTilt.setFromAxisAngle(X_AXIS, tilt.angle);
    this.tokenLift = tilt.lift;
  }

  private updateAims(dt: number): void {
    for (const a of this.aims) {
      if (!a.active) continue;
      a.age += dt * a.rate;
      if (a.age >= a.duration) {
        this.endAim(a);
        continue;
      }
      // Ends follow their anchors (lunges, re-flows); a vanished end keeps its last point.
      const r = a.ribbon;
      if (this.slotPoint(a.from, this.tmpA, false) && this.slotPoint(a.to, this.tmpB, false)) r.setPath(this.tmpA, this.tmpB);
      const drawIn = Math.min(0.28, a.duration * 0.35);
      const head = easeOutQuad(Math.min(1, a.age / drawIn));
      const clear = Math.min(1, Math.max(0, (a.age - a.duration * 0.6) / (a.duration * 0.4)));
      r.setDraw(head, clear * clear * (3 - 2 * clear));
      r.update(dt * a.rate);
      if (a.head) {
        r.pointAt(a.head.u.uCenter.value, head);
        // Burns while drawing in, then settles on the target and fades with the ribbon.
        a.head.u.uP.value = head < 1 ? 0 : Math.min(0.9, 0.35 + clear * 0.55);
        a.head.u.uAge.value = Math.max(0, a.age - drawIn);
      }
    }
  }

  private endAim(a: AimSlot): void {
    a.active = false;
    a.ribbon.mesh.visible = false;
    if (a.head) {
      this.quads.release(a.head);
      a.head = null;
    }
  }

  private aimQuadStolen(item: QuadItem): void {
    for (const a of this.aims) if (a.head === item) a.head = null;
  }

  /**
   * An attack wind-up was dropped (`unit.attackCancel`): effects the attacker started that have
   * not reached their impact yet end now.
   */
  cancelFrom(attacker: EntityRef): void {
    const key = entityKey(attacker);
    for (const inst of this.instances) {
      if (inst.active && inst.effect && inst.source.key === key && inst.age < inst.effect.impactAt) this.retire(inst);
    }
  }

  /** Stops an instance (looping auras); what it already spawned fades out naturally. */
  stop(id: number): void {
    for (const inst of this.instances) if (inst.active && inst.id === id) this.retire(inst);
  }

  isPlaying(id: number): boolean {
    for (const inst of this.instances) if (inst.active && inst.id === id) return true;
    return false;
  }

  /** Drops everything (board resync, scene change, gallery seek). */
  clear(): void {
    for (const inst of this.instances) if (inst.active) this.retire(inst);
    this.stopTravelSounds(true);
    for (const a of this.aims) if (a.active) this.endAim(a);
    this.timed.clear();
    this.projectiles.clear();
    this.beams.clear();
    this.ribbons.clear();
    this.quads.releaseAll();
    this.strips.releaseAll();
    this.particles.clear();
    this.numbers.clear();
    for (const p of this.pendingNumbers) p.active = false;
    this.numberSides.clear();
    this.glow.clear();
    this.shards.clear();
    this.diedAt.clear();
    this.flashes.fill(-1e6);
    this.flashSerials.fill(-1);
    for (const rec of this.shatters) {
      rec.active = false;
      rec.art?.release();
      rec.art = null;
    }
  }

  /** Restarts the seed sequence (deterministic gallery frames). */
  reseed(seed = 1): void {
    this.seedSeq = seed;
  }

  /** Advances by `dt` scaled game seconds. */
  update(dt: number): void {
    // The clock already clamps; a stalled tab or a bad caller must not fast-forward effects either.
    dt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), MAX_STEP) : 0;
    this.time += dt;
    this.stopTravelSounds(false);
    for (const inst of this.instances) if (inst.active) this.step(inst, dt);
    this.timed.update(dt);
    this.projectiles.update(dt);
    this.beams.update(dt);
    this.ribbons.update(dt);
    this.updateShatters();
    this.shards.update(dt);
    this.particles.update(this.time);
    this.updateNumbers();
    this.numbers.update(dt, this.viewportW, this.viewportH);
    this.glow.update(dt);
    this.updateAims(dt);
  }

  /**
   * Live counts. `effects` = active instances; `lean` = those started over the budget (impact
   * layers only), so `effects - lean` ≤ `maxEffects`.
   */
  stats(): { effects: number; lean: number; quads: number; projectiles: number; particles: number } {
    let effects = 0;
    let lean = 0;
    for (const inst of this.instances) {
      if (!inst.active) continue;
      effects += 1;
      if (inst.lean) lean += 1;
    }
    return { effects, lean, quads: this.quads.activeCount, projectiles: this.projectiles.active, particles: this.particles.size };
  }

  dispose(): void {
    this.clear();
    this.particles.dispose();
    this.quads.dispose();
    this.strips.dispose();
    this.numbers.dispose();
    this.glow.dispose();
    for (const a of this.aims) a.ribbon.dispose();
    this.shards.dispose();
  }

  /** Board hook for persistent overlays (the board may remount with a new handler). */
  setOverlayHandler(handler: VfxHost['overlay'] | null): void {
    this.overlayHandler = handler ?? null;
  }

  /** The loaded `pieces.token.shatter` scene (null: procedural fracture). */
  setShatterTemplate(root: Object3D | null): void {
    this.shards.setTemplate(root);
  }

  /** Card art for shattered tokens (the scene passes its card-art cache). */
  setArtProvider(provider: ArtProvider | null): void {
    this.artProvider = provider;
  }

  // ------------------------------------------------------------------ scheduling

  /**
   * A slot for a new instance. `maxEffects` caps active instances (nested ones included): over
   * it the oldest finished tail makes room, and when there is none the new effect plays lean
   * (impact layers only) instead of being dropped. Never evicted: instances before their impact,
   * looping effects (auras), and instances whose `step()` is running (a nested play's parent).
   * The last `NEST_RESERVE` slots are kept for nested plays; in an emergency the pool grows.
   */
  private allocate(nested: boolean): Instance | null {
    let full = 0;
    let freeCount = 0;
    let free: Instance | null = null;
    for (const inst of this.instances) {
      if (inst.active) {
        if (!inst.lean) full += 1;
      } else {
        freeCount += 1;
        if (!free) free = inst;
      }
    }
    let slot: Instance | null = null;
    if (full >= this.settings.maxEffects) {
      // Over budget: the oldest finished tail makes room.
      const tail = this.oldestTail();
      if (tail) {
        if (!tail.lean) full -= 1;
        this.retire(tail);
        slot = tail;
      }
    }
    if (!slot && free && (nested || freeCount > NEST_RESERVE)) slot = free;
    if (!slot) {
      const tail = this.oldestTail();
      if (tail) {
        if (!tail.lean) full -= 1;
        this.retire(tail);
        slot = tail;
      }
    }
    if (!slot && this.instances.length < this.poolSize * OVERFLOW_FACTOR) {
      log.warnOnce('vfx', 'pool-grow', `effect instance pool grew past ${this.poolSize} (all effects before their impact)`);
      slot = newInstance();
      this.instances.push(slot);
    }
    if (!slot) slot = free;
    // Still no room in the budget: the new effect plays lean (impact layers only).
    this.allocLean = full >= this.settings.maxEffects;
    return slot;
  }

  /** The oldest instance past its impact that may be dropped (not looping, not stepping). */
  private oldestTail(): Instance | null {
    let oldest: Instance | null = null;
    for (const inst of this.instances) {
      const effect = inst.effect;
      if (!inst.active || !effect || effect.loop || inst.age < effect.impactAt) continue;
      if (this.stepping.includes(inst)) continue;
      if (!oldest || inst.serial < oldest.serial) oldest = inst;
    }
    return oldest;
  }

  private step(inst: Instance, dt: number): void {
    const effect = inst.effect;
    if (!effect) {
      inst.active = false;
      return;
    }
    inst.age += dt * inst.rate;
    const age = inst.age;
    if (!inst.startSound) {
      inst.startSound = true;
      if (effect.sound?.start) this.emitSound(inst, effect.sound.start, inst.source.ref ?? inst.targets[0].ref);
      if (effect.loop && effect.sound?.loop && !inst.silent && this.host.loopStart) {
        inst.loopKey = `${inst.serial}:loop:0`;
        const at = inst.targetCount > 0 ? inst.targets[0].ref : inst.source.ref;
        this.host.loopStart(inst.loopKey, effect.sound.loop, at, at, 0);
      }
    }
    if (!inst.impactSound && age >= effect.impactAt) {
      inst.impactSound = true;
      if (effect.sound?.impact) {
        this.emitSound(inst, effect.sound.impact, inst.targetCount > 0 ? inst.targets[0].ref : null);
        inst.impactSounds = 1;
        inst.lastImpactSound = age;
      }
    }
    const layers = effect.layers;
    const n = Math.min(layers.length, MAX_LAYERS);
    const serial = inst.serial;
    let pending = false;
    this.stepping.push(inst);
    for (let i = 0; i < n; i += 1) {
      const layer = layers[i];
      const count = this.fanOut(inst, layer);
      const stagger = layer.stagger ?? (layer.kind === 'beam' && layer.chain ? 0.12 : 0);
      while (inst.fired[i] < count && age >= layer.at + inst.fired[i] * stagger) {
        const k = inst.fired[i];
        inst.fired[i] += 1;
        if (this.allowed(layer) && this.matches(inst, layer, k) && !(inst.lean && layer.at < effect.impactAt - 0.02 && LEAN_SKIP.has(layer.kind))) {
          if (k > 0 && stagger > 0) this.staggeredImpactSound(inst, effect, layer, k);
          this.fire(inst, layer, k);
        }
        // A nested play may have stopped this instance (clear) — never continue as another effect.
        if (!inst.active || inst.serial !== serial) {
          this.stepping.pop();
          return;
        }
      }
      if (inst.fired[i] < count) pending = true;
    }
    this.stepping.pop();
    if (!pending && age >= effect.duration) {
      if (effect.loop && effect.loop.period > 0) {
        inst.age = age % effect.loop.period;
        this.nextPeriod(inst);
      } else this.retire(inst);
    } else if (effect.loop && effect.loop.period > 0 && age >= effect.loop.period && !pending) {
      inst.age = age - effect.loop.period;
      this.nextPeriod(inst);
    }
  }

  /** A looping effect starts its next period: layers and the impact sound play again. */
  private nextPeriod(inst: Instance): void {
    inst.fired.fill(0);
    inst.impactSound = false;
    inst.impactSounds = 0;
  }

  /** Ends an instance (finished, stopped, evicted): a running loop sound stops with it. */
  private retire(inst: Instance): void {
    inst.active = false;
    if (inst.loopKey) {
      this.host.loopStop?.(inst.loopKey, 250);
      inst.loopKey = null;
    }
  }

  private emitSound(inst: Instance, id: string, at: EntityRef | null): void {
    if (!inst.silent) this.host.sound?.(id, at);
  }

  /** Impact sound again for the k-th staggered target of an impact layer (capped, spaced). */
  private staggeredImpactSound(inst: Instance, effect: EffectDescriptor, layer: EffectLayer, k: number): void {
    const id = effect.sound?.impact;
    if (!id || Math.abs(layer.at - effect.impactAt) > 0.03) return;
    if (inst.impactSounds >= MAX_IMPACT_SOUNDS || inst.age - inst.lastImpactSound < IMPACT_SOUND_SPACING) return;
    inst.impactSounds += 1;
    inst.lastImpactSound = inst.age;
    this.emitSound(inst, id, inst.targets[Math.min(k, inst.targetCount - 1)]?.ref ?? null);
  }

  /** How many times a layer fires: once, or once per target for `allTargets` and chains. */
  private fanOut(inst: Instance, layer: EffectLayer): number {
    const many = inst.targetCount > 1 ? inst.targetCount : 1;
    if (layer.kind === 'beam') return layer.chain || layer.to === 'allTargets' || layer.from === 'allTargets' ? many : 1;
    if (layer.kind === 'projectile') return layer.to === 'allTargets' || layer.from === 'allTargets' ? many : 1;
    if ('on' in layer && layer.on === 'allTargets') return many;
    return 1;
  }

  private allowed(layer: EffectLayer): boolean {
    if (layer.minTier && TIER_RANK[this.settings.tier] < TIER_RANK[layer.minTier]) return false;
    if (this.settings.reducedMotion) {
      if (layer.reducedMotion === 'skip') return false;
      if (layer.kind === 'screenShake' || layer.kind === 'hitStop' || layer.kind === 'slowMotion') return false;
    }
    return true;
  }

  /** Entity a sound layer is positioned at (its `on` anchor when it has one). */
  private soundAt(inst: Instance, layer: EffectLayer, k: number): EntityRef | null {
    const anchor = 'on' in layer ? layer.on : undefined;
    const slot = anchor !== undefined ? this.slotOf(inst, anchor, k) : inst.targetCount > 0 ? inst.targets[0] : inst.source;
    return slot?.ref ?? null;
  }

  /** `mode` / `when` filters (targeting mode of the play, per-target outcomes). */
  private matches(inst: Instance, layer: EffectLayer, k: number): boolean {
    if (layer.mode && inst.targetMode && layer.mode !== inst.targetMode) return false;
    const when = layer.when;
    if (!when || !inst.hasOutcomes) return true;
    const anchor = this.perTargetAnchor(layer);
    if (anchor === 'allTargets' || anchor === 'target') {
      const index = anchor === 'target' ? 0 : Math.min(k, inst.targetCount - 1);
      const outcome = inst.targetCount > 0 ? inst.targets[index].outcome : null;
      return outcome === null || when.includes(outcome);
    }
    for (let i = 0; i < inst.targetCount; i += 1) {
      const outcome = inst.targets[i].outcome;
      if (outcome === null || when.includes(outcome)) return true;
    }
    return false;
  }

  /** The anchor that makes a layer per-target (`on`, or `to` of projectiles/beams). */
  private perTargetAnchor(layer: EffectLayer): Anchor | null {
    if (layer.kind === 'beam' && layer.chain) return 'allTargets';
    if (layer.kind === 'projectile' || layer.kind === 'beam') return layer.from === 'allTargets' ? 'allTargets' : layer.to;
    return 'on' in layer && layer.on !== undefined ? layer.on : null;
  }

  // ------------------------------------------------------------------ anchors

  private slotPoint(slot: Slot, out: Vector3, ground: boolean): boolean {
    if (slot.key) {
      if (this.anchorPoint(slot.key, slot.kind, out, ground)) {
        slot.useKey = slot.key;
        slot.useKind = slot.kind;
        return true;
      }
      // A unit (or its card) that already left the board: its last slot (`meta.ghosts`).
      if (slot.ghost) {
        ghostPoint(slot.ghost, ground, out);
        slot.useKey = null;
        slot.useKind = 'unit';
        return true;
      }
      // Spells: the caster is a card with no anchor of its own → the caster's hero.
      if (slot.heroKey && this.anchorPoint(slot.heroKey, 'hero', out, ground)) {
        slot.useKey = slot.heroKey;
        slot.useKind = 'hero';
        return true;
      }
    }
    if (slot.hasPoint) {
      out.copy(slot.point);
      if (ground) out.y = GROUND_Y;
      return true;
    }
    if (slot.key && import.meta.env.DEV) log.warnOnce('vfx', `anchor:${slot.key}`, `no anchor for ${slot.key}: its layers are skipped`);
    return false;
  }

  private anchorPoint(key: string, kind: EntityRef['kind'], out: Vector3, ground: boolean): boolean {
    const ok = ground ? this.anchors.base(key, out) : this.anchors.hit(key, kind, out);
    if (ok && ground) out.y = GROUND_Y;
    return ok;
  }

  private slotOf(inst: Instance, anchor: Anchor, k: number): Slot | null {
    if (typeof anchor !== 'string') return null;
    const hasSource = inst.source.key !== null || inst.source.hasPoint;
    switch (anchor) {
      case 'source':
        return hasSource ? inst.source : inst.targetCount > 0 ? inst.targets[0] : null;
      case 'target':
        return inst.targetCount > 0 ? inst.targets[0] : hasSource ? inst.source : null;
      case 'allTargets':
        return inst.targetCount > 0 ? inst.targets[Math.min(k, inst.targetCount - 1)] : hasSource ? inst.source : null;
      default:
        return null;
    }
  }

  private resolve(inst: Instance, anchor: Anchor, k: number, out: Vector3, ground: boolean, offset?: readonly [number, number, number]): boolean {
    let ok = false;
    if (typeof anchor === 'string') {
      if (anchor === 'boardCenter') {
        out.set(0, ground ? GROUND_Y : ENTITY_HIT_HEIGHT.unit, 0);
        ok = true;
      } else if (anchor === 'opposingHero') {
        const side: Side = inst.source.side === 'opponent' ? 'self' : 'opponent';
        ok = this.anchorPoint(side === 'self' ? 'hero:self' : 'hero:opponent', 'hero', out, ground);
      } else if (anchor === 'sourceSide' || anchor === 'targetSide') {
        const slot = anchor === 'sourceSide' ? inst.source : inst.targets[0];
        const side: Side = slot.side ?? (anchor === 'sourceSide' ? 'self' : 'opponent');
        this.anchors.side(side, out);
        if (ground) out.y = GROUND_Y;
        ok = true;
      } else {
        const slot = this.slotOf(inst, anchor, k);
        ok = slot ? this.slotPoint(slot, out, ground) : false;
      }
    } else if ('world' in anchor) {
      out.set(anchor.world[0], ground ? GROUND_Y : anchor.world[1], anchor.world[2]);
      ok = true;
    } else if (this.camera) {
      this.anchors.screen(this.camera, anchor.screen[0], anchor.screen[1], anchor.depth ?? 6, out, this.tmpC);
      ok = true;
    }
    if (ok && offset) out.set(out.x + offset[0], out.y + offset[1], out.z + offset[2]);
    return ok;
  }

  /** Entity followed by a layer (null for fixed anchors or `follow: false`). */
  private followOf(inst: Instance, layer: EffectLayer & { on?: Anchor }, k: number, byDefault: boolean): Slot | null {
    if (!(layer.follow ?? byDefault) || layer.on === undefined) return null;
    const slot = this.slotOf(inst, layer.on, k);
    if (!slot || !slot.key) return null;
    // Settles `useKey` (a spell's card falls back to its hero).
    this.slotPoint(slot, this.tmpC, false);
    return slot;
  }

  private color(inst: Instance, token: ThemeColor | undefined, fallback: ThemeColor, intensity: number): Color {
    return this.tmpColor.copy(linearColor(resolveThemeColor(token, inst.theme, fallback, inst.ctx.sideColor))).multiplyScalar(intensity);
  }

  // ------------------------------------------------------------------ layers

  private fire(inst: Instance, layer: EffectLayer, k: number): void {
    switch (layer.kind) {
      case 'castCircle':
        return this.castCircle(inst, layer, k);
      case 'projectile':
        return this.projectile(inst, layer, k);
      case 'beam':
        return this.beam(inst, layer, k);
      case 'burst':
        return this.burst(inst, layer, k);
      case 'shockwave':
        return this.shockwave(inst, layer, k);
      case 'decal':
        return this.decal(inst, layer, k);
      case 'flash':
        return this.flash(inst, layer, k);
      case 'column':
        return this.column(inst, layer, k);
      case 'godRays':
        return this.godRays(inst, layer, k);
      case 'ribbon':
        return this.ribbon(inst, layer, k);
      case 'light':
        return this.light(inst, layer, k);
      case 'shatter':
        return this.shatter(inst, layer, k);
      case 'overlay':
        return this.overlay(inst, layer, k);
      case 'screenShake':
        this.host.shake?.(layer.level);
        return;
      case 'hitStop':
        // Racing through a backlog: no freeze frames (same rule as the director's accents).
        if (inst.rate <= 2) this.host.hitStop?.(Math.min(200, layer.ms));
        return;
      case 'slowMotion':
        if (inst.rate <= 1.5) this.host.slowMotion?.(layer.ms);
        return;
      case 'sound':
        this.emitSound(inst, layer.id, this.soundAt(inst, layer, k));
        return;
      case 'effect':
        return this.compose(inst, layer, k);
      case 'custom': {
        const layers = customLayers(layer.impl, layer.params);
        if (!layers) {
          log.warnOnce('vfx', `custom:${layer.impl}`, `unknown custom effect ${layer.impl}`);
          return;
        }
        this.nested(inst, { id: `custom.${layer.impl}`, element: inst.element, impactAt: 0, duration: 4, layers }, layer.on ?? 'target', 'source', k);
        return;
      }
    }
  }

  /** Plays a nested effect with `on` as its target and `from` as its source. */
  private nested(inst: Instance, effect: EffectDescriptor | EffectId, on: Anchor, from: Anchor, k: number, element?: Element): void {
    const target = this.slotOf(inst, on, k);
    const source = this.slotOf(inst, from, k);
    const tp = this.resolve(inst, on, k, this.tmpA, false) ? this.tmpA : null;
    const sp = this.resolve(inst, from, k, this.tmpB, false) ? this.tmpB : null;
    const targetRef = target?.ref ?? null;
    this.play(
      {
        effect,
        source: source?.ref ?? null,
        targets: targetRef ? [targetRef] : [],
        sourcePoint: sp,
        targetPoint: tp,
        element: element ?? inst.element,
        rate: inst.rate,
        side: inst.source.side ?? undefined,
        direction: inst.dir,
        seed: Math.floor(inst.rng.next() * 0xffffffff),
      },
      inst.depth + 1,
    );
  }

  private compose(inst: Instance, layer: Layer<'effect'>, k: number): void {
    this.nested(inst, layer.effect, layer.on ?? 'target', layer.from ?? 'source', k, layer.element);
  }

  private land(landing: ProjectileLanding): void {
    if (!landing.impact) return;
    this.play(
      {
      effect: landing.impact,
      source: landing.source,
      targets: landing.target ? [landing.target] : [],
      targetPoint: landing.point,
      element: landing.elementName as Element,
      rate: landing.rate,
      direction: landing.direction,
      },
      landing.depth + 1,
    );
  }

  private quad(mode: QuadMode, orient: 'ground' | 'billboard' | 'aligned' | 'upright', renderOrder: number, inst: Instance): QuadItem | null {
    const q = this.quads.acquire(mode, orient, renderOrder);
    if (!q) return null;
    q.u.uRampRow.value = RAMP[inst.theme.ramp];
    q.u.uSeed.value = inst.rng.next() * 10;
    return q;
  }

  private castCircle(inst: Instance, layer: Layer<'castCircle'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const q = this.quad('sigil', 'ground', 20, inst);
    if (!q) return;
    // Wider than what stands on it, so the glyph ring shows around a token or hero.
    const on = this.slotOf(inst, layer.on, k);
    const r = (on?.useKey ? (on.useKind === 'hero' ? 1.85 : on.useKind === 'card' ? 1.1 : 1.3) : 1.25) * (layer.scale ?? 1);
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(r, r);
    const style = layer.style === 'holy' ? 1 : layer.style === 'hex' ? 2 : layer.style === 'star' ? 3 : 0;
    q.u.uParams.value.set(layer.spin ?? 0.25, style, 0, 0);
    q.u.uColor.value.copy(this.color(inst, layer.color, 'core', GLOW.sigil));
    const follow = this.followOf(inst, layer, k, true);
    this.timed.start(q, layer.duration, inst.rate, { followKey: follow?.useKey, followKind: follow?.useKind, ground: true, offset: offsetOf(layer.offset) });
  }

  private projectile(inst: Instance, layer: Layer<'projectile'>, k: number): void {
    const from = this.tmpA;
    const to = this.tmpB;
    if (!this.resolve(inst, layer.from, k, from, false, layer.offset)) return;
    if (!this.resolve(inst, layer.to, k, to, false)) return;
    const target = this.slotOf(inst, layer.to, k);
    const source = this.slotOf(inst, layer.from, k);
    this.refs.source = source?.ref ?? null;
    this.refs.target = target?.ref ?? null;
    this.projectiles.launch(layer, from, to, inst.ctx, inst.element, Math.floor(inst.rng.next() * 0xffffffff), this.refs, inst.depth);
    this.travelSound(inst, layer, k);
  }

  /** `sound.travel`: a loop per projectile in flight (max 3 per play), stopped when it lands. */
  private travelSound(inst: Instance, layer: Layer<'projectile'>, k: number): void {
    const id = inst.effect?.sound?.travel;
    if (!id || inst.silent || !this.host.loopStart || inst.travelSounds >= MAX_TRAVEL_SOUNDS) return;
    let slot: TravelLoop | null = null;
    for (const t of this.travelLoops) if (!t.key) slot = t;
    if (!slot) return;
    inst.travelSounds += 1;
    const travel = layer.travel / inst.rate;
    slot.key = `${inst.serial}:${inst.travelSounds}:${k}`;
    slot.until = this.time + travel;
    this.host.loopStart(slot.key, id, this.refs.source, this.refs.target, travel);
  }

  /** Stops travel loops whose projectile has landed (or all of them). */
  private stopTravelSounds(all: boolean): void {
    for (const t of this.travelLoops) {
      if (!t.key || (!all && this.time < t.until)) continue;
      this.host.loopStop?.(t.key, 90);
      t.key = null;
    }
  }

  private beam(inst: Instance, layer: Layer<'beam'>, k: number): void {
    const from = this.tmpA;
    const to = this.tmpB;
    if (layer.chain && k > 0) {
      // Hop k: previous target → this target.
      if (!this.slotPoint(inst.targets[Math.min(k - 1, inst.targetCount - 1)], from, false)) return;
    } else if (!this.resolve(inst, layer.from, k, from, false, layer.offset)) return;
    const toAnchor: Anchor = layer.chain ? 'allTargets' : layer.to;
    if (!this.resolve(inst, toAnchor, k, to, false)) return;
    this.beams.fire(layer, from, to, inst.theme, GLOW.beam, inst.rate, Math.floor(inst.rng.next() * 0xffffffff));
  }

  private burst(inst: Instance, layer: Layer<'burst'>, k: number): void {
    const ground = layer.shape === 'disc' || layer.shape === 'ring';
    if (!this.resolve(inst, layer.on, k, this.tmpA, ground, layer.offset)) return;
    if (ground) this.tmpA.y += 0.08;
    const r = this.req;
    r.preset = layer.particles;
    r.count = layer.count;
    r.shape = layer.shape;
    r.radius = layer.radius;
    r.direction = layer.direction;
    r.emitFor = layer.emitFor;
    r.delay = 0;
    r.impact = inst.effect ? layer.at >= inst.effect.impactAt - 0.02 : false;
    this.forward.copy(inst.dir);
    r.forward = this.forward;
    r.speed = layer.speed;
    r.life = layer.life ?? layer.duration;
    r.size = layer.size;
    r.sizeEnd = layer.sizeEnd;
    r.gravity = layer.gravity;
    r.drag = layer.drag;
    r.spread = layer.spread;
    r.turbulence = layer.turbulence;
    r.orbit = layer.orbit;
    r.attract = layer.attract;
    r.color = layer.color;
    r.colorEnd = layer.colorEnd;
    r.hot = layer.hot;
    r.blend = layer.blend;
    r.intensity = layer.intensity;
    emitParticles(this.particles, r, this.tmpA, inst.ctx);
  }

  private shockwave(inst: Instance, layer: Layer<'shockwave'>, k: number): void {
    const style = layer.style ?? 'ground';
    const ground = style === 'ground';
    if (!this.resolve(inst, layer.on, k, this.tmpA, ground, layer.offset)) return;
    const q = ground ? this.quad('shockwave', 'ground', 20, inst) : this.quad('ring', 'billboard', 52, inst);
    if (!q) return;
    const r = layer.radius * (style === 'dome' ? 1.2 : 1);
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(r, r);
    q.u.uParams.value.set(layer.thickness ?? 0.22, 0, 0, 0);
    q.u.uColor.value.copy(this.color(inst, layer.color, 'core', GLOW.ring));
    this.timed.start(q, (layer.duration ?? 0.5) * (this.settings.reducedMotion ? 1.4 : 1), inst.rate);
  }

  private decal(inst: Instance, layer: Layer<'decal'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const mode: QuadMode =
      layer.decal === 'scorch' ? 'scorch' : layer.decal === 'frost' ? 'frost' : layer.decal === 'crack' ? 'crack' : layer.decal === 'holyGlyph' ? 'holyGlyph' : layer.decal === 'lightPool' ? 'lightPool' : 'sigil';
    const q = this.quad(mode, 'ground', 10, inst);
    if (!q) return;
    const size = layer.size ?? 1.1;
    const duration = layer.fadeAfter + 0.7;
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(size, size);
    q.u.uRot.value = inst.rng.range(0, Math.PI * 2);
    q.u.uParams.value.set(mode === 'sigil' ? 0.04 : layer.fadeAfter / duration, 0, 0, 0);
    q.u.uColor.value.copy(this.color(inst, layer.color, 'core', GLOW.decal));
    if (mode === 'frost') q.u.uRampRow.value = RAMP.ice;
    this.timed.start(q, duration, inst.rate);
  }

  private flash(inst: Instance, layer: Layer<'flash'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, false, layer.offset)) return;
    const calm = this.settings.reducedMotion;
    const style = calm ? 'glow' : (layer.style ?? inst.theme.flash);
    const mode: QuadMode = style === 'starburst' ? 'starburst' : style === 'cross' ? 'cross' : style === 'ring' ? 'ring' : style === 'rays' ? 'rays' : 'glow';
    const q = this.quad(mode, 'billboard', 52, inst);
    if (!q) return;
    // Inked comic shapes carry scale (up to 2.2 token radii, briefly, on one target); light stays tight.
    const inked = mode === 'starburst' || mode === 'cross' || mode === 'rays';
    const single = layer.on !== 'allTargets' || inst.targetCount <= 1;
    const max = inked && single ? FLASH_LIMITS.inkedRadius : FLASH_LIMITS.lightRadius;
    const size = Math.min(layer.size ?? 1.0, max);
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(size, size);
    q.u.uRot.value = inst.rng.range(-0.3, 0.3);
    q.u.uParams.value.set(calm ? 1 : 0, mode === 'rays' ? (layer.rays ?? 14) : 0, 0, 0);
    q.u.uSeed.value = inst.rng.next();
    q.u.uColor.value.copy(this.color(inst, layer.color, 'white', GLOW.flash * (calm ? 0.55 : 1)));
    const opacity = this.flashStack(this.tmpA, inst.serial);
    q.u.uOpacity.value = opacity;
    let base = Math.min(layer.duration ?? (style === 'starburst' || style === 'rays' ? 0.36 : 0.26), VFX_LIMITS.flashDuration);
    if (size > FLASH_LIMITS.lightRadius) base = Math.min(base, FLASH_LIMITS.bigInkedDuration);
    this.timed.start(q, base * (calm ? 1.8 : 1), inst.rate);
    if (!this.bloom) {
      // Low tier: the halo bloom would add around the hot core. One glow card per hit point (a hit's
      // own layered flashes do not sum into a wash); inked shapes carry the scale, so their card stays tight.
      const halo = Math.min(size * 1.5, inked ? FLASH_LIMITS.lightRadius : 1.5);
      this.glow.spawn(this.tmpA, halo, this.color(inst, layer.color, 'core', 1), (base * 1.6) / inst.rate, 0.55 * (this.flashHaloStacked ? VFX_LIMITS.stackOpacity : opacity));
    }
  }


  /**
   * Opacity for a flash at `at`: stacked flashes on one point from DIFFERENT effects (several
   * effects on one hit) stay bounded; the layers of one effect's own hit (body, inner body, core,
   * ray fan) are authored together and keep full opacity.
   */
  private flashStack(at: Vector3, serial: number): number {
    const f = this.flashes;
    let stacked = false;
    let any = false;
    for (let i = 0; i < RECENT_FLASHES; i += 1) {
      const dx = f[i * 3] - at.x;
      const dz = f[i * 3 + 1] - at.z;
      if (this.time - f[i * 3 + 2] < VFX_LIMITS.stackWindow && dx * dx + dz * dz < VFX_LIMITS.stackDistance * VFX_LIMITS.stackDistance) {
        any = true;
        if (this.flashSerials[i] !== serial) stacked = true;
      }
    }
    this.flashHaloStacked = any;
    const c = this.flashCursor;
    f[c * 3] = at.x;
    f[c * 3 + 1] = at.z;
    f[c * 3 + 2] = this.time;
    this.flashSerials[c] = serial;
    this.flashCursor = (c + 1) % RECENT_FLASHES;
    return stacked ? VFX_LIMITS.stackOpacity : 1;
  }

  private column(inst: Instance, layer: Layer<'column'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const style = layer.style ?? inst.theme.column;
    const q = this.quad('column', 'upright', 50, inst);
    if (!q) return;
    const radius = Math.min(layer.radius ?? 0.6, VFX_LIMITS.columnRadius);
    const height = layer.height ?? 3.2;
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(radius, height / 2);
    q.u.uParams.value.set(style === 'light' ? 0 : style === 'fire' ? 1 : style === 'frost' ? 2 : 3, 0, 0, 0);
    q.u.uRampRow.value = style === inst.theme.column ? RAMP[inst.theme.ramp] : style === 'light' ? RAMP.holy : style === 'fire' ? RAMP.fire : style === 'frost' ? RAMP.frost : RAMP.shadow;
    q.u.uColor.value.copy(this.color(inst, layer.color, 'white', GLOW.column));
    const follow = this.followOf(inst, layer, k, true);
    this.timed.start(q, layer.duration, inst.rate, { followKey: follow?.useKey, followKind: follow?.useKind, ground: true, offset: offsetOf(layer.offset) });
    // The stone lights up under the column.
    const pool = this.quad('lightPool', 'ground', 10, inst);
    if (pool) {
      pool.u.uCenter.value.copy(this.tmpA);
      const pr = Math.min(radius * 2.2, VFX_LIMITS.lightRadius);
      pool.u.uSize.value.set(pr, pr);
      pool.u.uColor.value.copy(this.color(inst, layer.color, 'core', style === 'shadow' ? 0.9 : GLOW.light));
      this.timed.start(pool, layer.duration, inst.rate, { followKey: follow?.useKey, followKind: follow?.useKind, ground: true });
    }
  }

  private godRays(inst: Instance, layer: Layer<'godRays'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, false, layer.offset)) return;
    const q = this.quad('godRays', 'billboard', 48, inst);
    if (!q) return;
    const size = Math.min(layer.size ?? 2.4, VFX_LIMITS.godRaysRadius);
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(size, size);
    q.u.uCameraBias.value = -0.6;
    q.u.uParams.value.set(layer.rays ?? 14, 0, 0, 0);
    q.u.uColor.value.copy(this.color(inst, layer.color, 'highlight', GLOW.godRays));
    this.timed.start(q, layer.duration, inst.rate, { spin: 0 });
  }

  private ribbon(inst: Instance, layer: Layer<'ribbon'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const follow = this.followOf(inst, layer, k, true);
    const hero = follow?.useKind === 'hero';
    const ramp = layer.ramp ? (layer.ramp === 'element' ? inst.theme.ramp : layer.ramp) : inst.theme.ramp;
    this.tmpA.y += 0.05;
    this.ribbons.start(
      {
        center: this.tmpA,
        followKey: follow?.useKey ?? null,
        followKind: follow?.useKind ?? 'unit',
        duration: layer.duration,
        radius: layer.radius ?? (hero ? 1.35 : 0.98),
        height: layer.height ?? 1.5,
        turns: layer.turns ?? 1.75,
        width: layer.width ?? 0.24,
        rampRow: RAMP[ramp],
        runes: layer.runes ?? false,
        down: layer.direction === 'down',
        intensity: GLOW.ribbon,
      },
      inst.ctx,
      Math.floor(inst.rng.next() * 0xffffffff),
    );
  }

  private light(inst: Instance, layer: Layer<'light'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const q = this.quad('lightPool', 'ground', 10, inst);
    if (!q) return;
    const r = Math.min(layer.radius ?? 1.4, VFX_LIMITS.lightRadius);
    q.u.uCenter.value.copy(this.tmpA);
    q.u.uSize.value.set(r, r);
    q.u.uColor.value.copy(this.color(inst, layer.color, 'core', GLOW.light * Math.min(layer.intensity ?? 1, 1.5)));
    const follow = this.followOf(inst, layer, k, true);
    this.timed.start(q, layer.duration, inst.rate, { followKey: follow?.useKey, followKind: follow?.useKind, ground: true });
  }

  /**
   * Token death, phase 1: cracks glow and a violet light gathers. The burst itself plays when
   * `unit.die` arrives (`burstShatter`), or at `burstAt` if it never does (no board, gallery).
   */
  private shatter(inst: Instance, layer: Layer<'shatter'>, k: number): void {
    if (!this.resolve(inst, layer.on, k, this.tmpA, true, layer.offset)) return;
    const burstAt = Math.max(0.05, (layer.burstAt ?? inst.effect?.impactAt ?? 0.3) - layer.at);
    const crack = this.quad('crack', 'ground', 10, inst);
    if (crack) {
      crack.u.uCenter.value.copy(this.tmpA);
      crack.u.uSize.value.set(0.95, 0.95);
      crack.u.uRampRow.value = RAMP.runeMagenta;
      crack.u.uParams.value.set(0.45, 0, 0, 0);
      crack.u.uColor.value.copy(this.color(inst, layer.color, '#B678FF', 2.2));
      this.timed.start(crack, burstAt + 1.2, inst.rate);
    }
    const pool = this.quad('lightPool', 'ground', 10, inst);
    if (pool) {
      pool.u.uCenter.value.copy(this.tmpA);
      pool.u.uSize.value.set(1.9, 1.9);
      pool.u.uColor.value.copy(this.color(inst, layer.color, '#9A5BFF', 1.4));
      this.timed.start(pool, burstAt + 0.9, inst.rate);
    }
    const slot = this.slotOf(inst, layer.on, k);
    // Fallback burst when no `unit.die` follows in time (gallery, effect previews).
    this.scheduleShatter(slot?.key ?? null, this.tmpA, burstAt / inst.rate + SHATTER_GRACE, inst.rate, true);
  }

  /**
   * Schedules a token burst `delay` scaled seconds from now. `fallback` bursts are cancelled
   * when `unit.die` for the same unit schedules the real one (`onUnitDie`).
   */
  private scheduleShatter(key: string | null, at: Vector3, delay: number, rate: number, fallback: boolean, art: ArtHandle | null = null): void {
    if (fallback && key !== null) {
      const died = this.diedAt.get(key);
      if (died !== undefined && this.time - died < DIED_MEMORY) return;
    }
    let rec: ShatterRecord | null = null;
    for (const s of this.shatters) {
      if (!s.active) {
        rec = s;
        break;
      }
    }
    if (!rec) {
      // Every record pending (more deaths than a full board): burst this one now.
      this.tmpC.set(at.x, GROUND_Y, at.z);
      this.burstToken(this.tmpC, rate, art);
      return;
    }
    rec.art = art;
    rec.active = true;
    rec.key = key;
    rec.at = this.time + delay;
    rec.point.set(at.x, GROUND_Y, at.z);
    rec.rate = rate;
    rec.fallback = fallback;
  }

  /**
   * `unit.die`: the unit left the snapshot; the board's ghost token cracks for `crackFor`
   * seconds, then the token bursts here.
   */
  onUnitDie(ref: EntityRef, crackFor: number, rate = 1, artKey?: string | null): void {
    const key = entityKey(ref);
    for (const rec of this.shatters) {
      if (rec.active && rec.fallback && rec.key === key) {
        rec.active = false;
        rec.art?.release();
        rec.art = null;
      }
    }
    this.diedAt.set(key, this.time);
    if (this.diedAt.size > 32) {
      for (const [k, t] of this.diedAt) if (this.time - t >= DIED_MEMORY) this.diedAt.delete(k);
    }
    if (!this.anchors.base(key, this.tmpC)) return;
    // Acquire the art now: it loads while the ghost token cracks.
    const art = artKey && this.artProvider ? this.artProvider(artKey) : null;
    this.scheduleShatter(key, this.tmpC, crackFor / Math.max(0.05, rate), rate, false, art);
  }

  private updateShatters(): void {
    for (const rec of this.shatters) {
      if (!rec.active || this.time < rec.at) continue;
      rec.active = false;
      this.burstToken(rec.point, rec.rate, rec.art);
      rec.art = null;
    }
  }

  /** A board token's burst: from its tilted pose (pieceTilt about +X, base lifted). */
  private burstToken(at: Vector3, rate: number, art: ArtHandle | null): void {
    this.tiltAt.copy(at);
    this.tiltAt.y += this.tokenLift;
    this.burstShatter(this.tiltAt, '#B678FF', rate, art, this.tokenTilt);
  }

  /**
   * Burst of a dying token (from the `shatter` fallback or `unit.die`): the fractured token
   * with the unit's art, plus debris, violet light and a ground ring. `art` is handed over
   * (released when the chunks are gone).
   */
  burstShatter(at: Vector3, color = '#B678FF', rate = 1, art: ArtHandle | null = null, orientation: Quaternion | null = null): void {
    this.shards.burst(at, art, rate, orientation);
    const local = this.burstCtx;
    (local.rng as SeededRng).seed(Math.imul(this.seedSeq++, 0x85ebca6b));
    local.rate = rate;
    local.countScale = TIER_COUNT[this.settings.tier] * (this.settings.reducedMotion ? 0.3 : 1);
    const origin = this.tmpC.copy(at);
    origin.y = TOKEN_MID;
    const r = this.req;
    resetRequest(r);
    r.preset = 'rocks';
    r.count = 10;
    r.shape = 'token';
    r.direction = 'radial';
    emitParticles(this.particles, r, origin, local);
    resetRequest(r);
    r.preset = 'crystalShards';
    r.count = 16;
    r.direction = 'radial';
    r.color = color as ThemeColor;
    emitParticles(this.particles, r, origin, local);
    resetRequest(r);
    r.preset = 'glowMotes';
    r.count = 18;
    r.direction = 'up';
    r.color = color as ThemeColor;
    emitParticles(this.particles, r, origin, local);
    const flash = this.quads.acquire('glow', 'billboard', 52);
    if (flash) {
      flash.u.uCenter.value.copy(origin);
      flash.u.uSize.value.set(VFX_LIMITS.flashRadius, VFX_LIMITS.flashRadius);
      flash.u.uRampRow.value = RAMP.runeMagenta;
      flash.u.uColor.value.copy(linearColor(color)).multiplyScalar(GLOW.flash);
      flash.u.uParams.value.set(0, 0, 0, 0);
      this.timed.start(flash, 0.4, rate);
    }
    if (!this.bloom) this.glow.spawn(origin, 1.6, linearColor(color), 0.6 / rate, 0.5);
    const ring = this.quads.acquire('shockwave', 'ground', 20);
    if (ring) {
      ring.u.uCenter.value.set(at.x, GROUND_Y, at.z);
      ring.u.uSize.value.set(1.6, 1.6);
      ring.u.uRampRow.value = RAMP.runeMagenta;
      ring.u.uParams.value.set(0.25, 0, 0, 0);
      ring.u.uColor.value.copy(linearColor(color)).multiplyScalar(1.8);
      this.timed.start(ring, 0.5, rate);
    }
  }

  private overlay(inst: Instance, layer: Layer<'overlay'>, k: number): void {
    const slot = this.slotOf(inst, layer.on, k);
    if (slot?.ref) (this.overlayHandler ?? this.host.overlay)?.(slot.ref, layer.overlay, layer.action);
    // `quiet`: the overlay itself (board material) is the whole visual; content adds the rest.
    if (layer.quiet || !this.resolve(inst, layer.on, k, this.tmpA, false, layer.offset)) return;
    const gold = layer.overlay === 'divineShield';
    const frost = layer.overlay === 'frostShell';
    const ramp = gold ? RAMP.shieldGold : frost ? RAMP.ice : layer.overlay === 'silence' ? RAMP.arcane : layer.overlay === 'stealth' ? RAMP.smoke : RAMP.physical;
    const tint = gold ? '#FFD66B' : frost ? '#BFF3FF' : layer.overlay === 'silence' ? '#B678FF' : '#E8E2D0';
    const ring = this.quad('ring', 'billboard', 52, inst);
    if (ring) {
      ring.u.uCenter.value.copy(this.tmpA);
      const s = layer.action === 'pop' ? VFX_LIMITS.flashRadius : 1.0;
      ring.u.uSize.value.set(s, s);
      ring.u.uRampRow.value = ramp;
      ring.u.uColor.value.copy(linearColor(tint)).multiplyScalar(layer.action === 'hit' ? 1.6 : 2.2);
      this.timed.start(ring, layer.action === 'pop' ? 0.45 : 0.35, inst.rate);
    }
    if (layer.action === 'gain' || layer.action === 'pop') {
      const r = this.req;
      resetRequest(r);
      r.preset = layer.action === 'pop' ? (gold ? 'hexShards' : frost ? 'iceShards' : 'glowMotes') : 'glowMotes';
      r.count = layer.action === 'pop' ? 34 : 16;
      r.direction = layer.action === 'pop' ? 'radial' : 'up';
      r.color = tint as ThemeColor;
      r.impact = true;
      emitParticles(this.particles, r, this.tmpA, inst.ctx);
    }
  }
}

/** Height of a token's middle (shatter origin). */
const TOKEN_MID = 0.18;
/** How long a fallback burst waits for `unit.die` after `burstAt` (scaled seconds). */
const SHATTER_GRACE = 0.35;

function resetRequest(r: EmitRequest): void {
  r.count = 1;
  r.shape = undefined;
  r.radius = undefined;
  r.direction = undefined;
  r.emitFor = undefined;
  r.delay = 0;
  r.impact = false;
  r.forward = null;
  r.speed = undefined;
  r.life = undefined;
  r.size = undefined;
  r.sizeEnd = undefined;
  r.gravity = undefined;
  r.drag = undefined;
  r.spread = undefined;
  r.turbulence = undefined;
  r.orbit = undefined;
  r.attract = undefined;
  r.color = undefined;
  r.colorEnd = undefined;
  r.hot = undefined;
  r.blend = undefined;
  r.intensity = undefined;
}

const OFFSET = { x: 0, y: 0, z: 0 };
function offsetOf(o: readonly [number, number, number] | undefined): { x: number; y: number; z: number } | null {
  if (!o) return null;
  OFFSET.x = o[0];
  OFFSET.y = o[1];
  OFFSET.z = o[2];
  return OFFSET;
}
