/**
 * Runtime materials for GLB material SLOTS (slots.ts, docs/ASSETS.md §6, README.md here).
 *
 * `materialForSlot(slot, opts)` returns the stylised material of a slot: shared and cached per
 * look (slot × owner × rarity × vertex colours × Blender texture/colour × knobs), so a board
 * full of tokens compiles a handful of programs and binds few materials. Never dispose or
 * mutate a returned material; `M_Art` is the exception (one new material per call, the caller
 * owns it).
 *
 * `applySlotMaterials(root, opts)` prepares a loaded (cloned) GLB scene in place: every mesh gets
 * its slot material, `__outline` hulls get the outline in their part's slot colour, `M_Art`
 * faces get their own art material, anchors and nodes are collected.
 */
import {
  Color,
  DoubleSide,
  FrontSide,
  type Mesh,
  MeshBasicMaterial,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { log } from '../../core/log';
import type { Rarity, Side } from '../../domain/types';
import { useQuality } from '../../quality/qualityStore';
import { COLORS } from '../../ui/tokens';
import { createArcaneMaterial, type ArcaneOptions } from './arcaneMaterial';
import { createArtMaterial, type ArtMaterial, type ArtShape } from './artMaterial';
import { downscaleTexture } from './downscaleTexture';
import { createGlowMaterial, createShadowMaterial } from './glow';
import { makeOutlineHull, OUTLINE_SUFFIX, OUTLINE_THICKNESS } from './outline';
import { RAMPS, rarityRamp, type Ramp } from './palette';
import { SLOT_COLOR_HEX, SLOT_SPECS, slotColor, slotOf, type SlotExtras, type SlotName } from './slots';

export interface SlotMaterialOptions {
  /** Owner of the object (owner rim on `M_Frame` and other `ownerRim` slots). */
  side?: Side | null;
  /** Card rarity: recolours `M_Gem_Rarity` (and `M_Frame` with `frameByRarity`). */
  rarity?: Rarity | null;
  /**
   * Recolour `M_Frame` by rarity too (silver / sapphire / amethyst / sun gold). Off by default:
   * the reference keeps every board frame gold and shows rarity on the gem and ornament.
   */
  frameByRarity?: boolean;
  /** Geometry has COLOR_0 (multiplies). */
  vertexColors?: boolean;
  /** Geometry has COLOR_1 (emissive mask). */
  emissiveMask?: boolean;
  /** Blender base texture (used per the slot's `map` mode). */
  map?: Texture | null;
  /** Blender base colour factor (linear). White counts as "not set". */
  color?: Color | null;
  /** glTF material extras knobs. */
  extras?: SlotExtras | Record<string, unknown> | null;
  doubleSided?: boolean;
}

const SURFACE_RAMPS: Partial<Record<SlotName, Ramp>> = {
  M_Stone: RAMPS.stone,
  M_Rock: RAMPS.rock,
  M_Enamel: RAMPS.enamel,
  M_Parchment: RAMPS.parchment,
  M_Leather: RAMPS.leather,
};

const METAL: Partial<Record<SlotName, { ramp: Ramp; shine: number; spec: number }>> = {
  M_Gold: { ramp: RAMPS.gold, shine: 0.1, spec: 0.6 },
  M_Silver: { ramp: RAMPS.silver, shine: 0.12, spec: 0.55 },
  M_Metal: { ramp: RAMPS.metal, shine: 0.06, spec: 0.35 },
};

const GEMS: Partial<Record<SlotName, Ramp>> = {
  M_Gem_Attack: RAMPS.gemAttack,
  M_Gem_Health: RAMPS.gemHealth,
  M_Gem_Mana: RAMPS.gemMana,
};

const clampKnob = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

function knobs(extras: SlotMaterialOptions['extras']) {
  const e = (extras ?? {}) as Record<string, unknown>;
  return {
    intensity: e.intensity,
    pulse: e.pulse,
    speed: e.speed,
    shine: e.shine,
  };
}

/** Blender colour, or null when it is the glTF default (white) / absent. */
function setColor(color: Color | null | undefined): Color | null {
  if (!color) return null;
  return color.r > 0.999 && color.g > 0.999 && color.b > 0.999 ? null : color;
}

const hex = (c: Color) => `#${c.getHexString()}`;

/** Side index of a `*_Self` / `*_Opponent` slot. */
function slotSide(slot: SlotName): Side | null {
  if (slot.endsWith('_Self')) return 'self';
  if (slot.endsWith('_Opponent')) return 'opponent';
  return null;
}

const cache = new Map<string, Material>();

/** Specular line of gold rims and ridges (near-white warm). */
const GOLD_SPEC = '#FFF0C0';

export type EndTurnCrystalState = 'ready' | 'hover' | 'waiting';

const endTurnCrystals = new Map<EndTurnCrystalState, Material>();

/**
 * The End Turn face (`end-turn__crystal`, a hexagonal cut lying flat) as in the reference: a deep
 * teal middle under the label inside a bright bevel band that carries the glow. `ready` (your
 * turn) glows past the bloom threshold, `hover` blooms more, `waiting` (not your turn) is a
 * desaturated, dim teal that does not glow. Shared and cached per state: swap, do not mutate.
 */
export function endTurnCrystalMaterial(state: EndTurnCrystalState): Material {
  const known = endTurnCrystals.get(state);
  if (known) return known;
  const teal = new Color(SLOT_COLOR_HEX.Teal);
  const grey = teal.r * 0.2126 + teal.g * 0.7152 + teal.b * 0.0722;
  const base = state === 'waiting' ? hex(teal.clone().lerp(new Color(grey, grey, grey), 0.7).multiplyScalar(0.6)) : hex(teal);
  const material = createArcaneMaterial({
    name: `end-turn-crystal:${state}`,
    family: 'crystal',
    tableCut: true,
    ramp: { shadow: base, mid: base, lit: base },
    albedo: base,
    core: base,
    edge: hex(new Color(base).lerp(new Color('#FFFFFF'), 0.5)),
    glow: state === 'hover' ? 2.8 : state === 'ready' ? 1.9 : 0.15,
    stageRim: 0.3,
  });
  endTurnCrystals.set(state, material);
  return material;
}

export type ManaCrystalState = 'lit' | 'spent';

const manaCrystals = new Map<ManaCrystalState, Material>();

/** Lit mana crystal body (shown ≈ #3FE8F0 with glow, as battlefield.png) and its empty socket (≈ #131F31). */
const MANA_CYAN = '#12D6EA';
const MANA_SOCKET = '#152234';

/**
 * The crystals of the mana bar (`pieces.mana.crystal` geometry, instanced) as in the reference.
 * `lit`: a faceted bright cyan crystal with the crystal family's shading (deep teal facets turned
 * away, near-white glint and rim on the facets facing the painted upper-left light) whose body
 * passes the bloom threshold a little, so a soft cyan halo spills onto the tray on medium/high and
 * it stays the brightest thing in the bar on low. The instance colour multiplies the body: keep it
 * neutral (1, 1, 1) at rest, raise it for flashes. `spent`: an EMPTY socket — flat near-black
 * navy, no facets, no light (only the tray's gold bezel shows around it). Shared and cached:
 * swap, do not mutate.
 */
export function manaCrystalMaterial(state: ManaCrystalState): Material {
  const known = manaCrystals.get(state);
  if (known) return known;
  const material =
    state === 'spent'
      ? new MeshBasicMaterial({ name: 'mana-crystal:spent', color: MANA_SOCKET })
      : createArcaneMaterial({
          name: 'mana-crystal:lit',
          family: 'crystal',
          manaCut: true,
          vertexColors: true,
          ramp: { shadow: MANA_CYAN, mid: MANA_CYAN, lit: MANA_CYAN },
          albedo: MANA_CYAN,
          core: MANA_CYAN,
          edge: hex(new Color(MANA_CYAN).lerp(new Color('#FFFFFF'), 0.6)),
          glow: 2.6,
          stageRim: 0.15,
        });
  manaCrystals.set(state, material);
  return material;
}

/** Long side of unlit GLB face textures on the low tier (px). */
export const UNLIT_LOW_MAX = 512;
const lowTier = () => useQuality.getState().tier === 'low';
const warned = new Set<string>();

function cacheKey(slot: SlotName, o: SlotMaterialOptions): string {
  const spec = SLOT_SPECS[slot];
  const k = knobs(o.extras);
  const color = setColor(o.color);
  return [
    slot,
    spec.ownerRim ? (o.side ?? '-') : '-',
    slot === 'M_Gem_Rarity' || (slot === 'M_Frame' && o.frameByRarity) ? (o.rarity ?? '-') : '-',
    o.vertexColors ? 'vc' : '',
    o.emissiveMask ? 'em' : '',
    spec.map !== 'ignored' && o.map ? o.map.uuid : '',
    spec.family === 'unlit' && o.map && lowTier() ? 'lo' : '',
    color && spec.map !== 'detail' ? color.getHexString() : '',
    k.intensity ?? '',
    k.pulse ?? '',
    k.speed ?? '',
    k.shine ?? '',
    o.doubleSided ? 'ds' : '',
  ].join('|');
}

function build(slot: SlotName, o: SlotMaterialOptions): Material {
  const spec = SLOT_SPECS[slot];
  const k = knobs(o.extras);
  const blenderColor = setColor(o.color);
  const map = spec.map === 'ignored' ? null : (o.map ?? null);
  const common: ArcaneOptions = {
    name: slot,
    vertexColors: o.vertexColors ?? false,
    doubleSided: o.doubleSided ?? false,
    speed: clampKnob(k.speed, 0, 8, 1),
  };
  const owner = spec.ownerRim ? (o.side ?? null) : null;
  const ownerRim = owner ? 0.7 : 0;
  const stageRim = spec.ownerRim ? 0.6 : 1;

  switch (spec.family) {
    case 'surface': {
      const ramp = SURFACE_RAMPS[slot] ?? RAMPS.toon;
      // albedo mode: texture × Blender colour IS the colour; palette mid when neither is set.
      const albedo = map ? (blenderColor ? hex(blenderColor) : '#FFFFFF') : blenderColor ? hex(blenderColor) : ramp.mid;
      return createArcaneMaterial({
        ...common,
        family: 'surface',
        ramp,
        albedo,
        map,
        side: owner,
        ownerRim,
        stageRim,
        doubleSided: common.doubleSided || slot === 'M_Cloth' || slot === 'M_Foliage',
        alphaTest: slot === 'M_Foliage' ? 0.5 : 0,
      });
    }
    case 'metal': {
      if (slot === 'M_Holo') break;
      const frameRamp = o.frameByRarity ? rarityRamp(o.rarity) : RAMPS.gold;
      const m = slot === 'M_Frame' ? { ramp: frameRamp, shine: 0.08, spec: 0.6 } : (METAL[slot] ?? { ramp: RAMPS.gold, shine: 0.07, spec: 0.6 });
      return createArcaneMaterial({
        ...common,
        family: 'metal',
        ramp: m.ramp,
        map, // detail: multiplies the palette colour (greyscale engraving)
        shine: clampKnob(k.shine, 0, 1, m.shine),
        // Metals (soft bands, see the shader): tops (dot ≈ 0.8) halfway to the highlight, bevels
        // turned to the key lit, walls turned away dark bronze: a gradient across every bevel.
        bandEdges: [0.4, 0.8],
        // Gold: a thin near-white line on the top edges facing the key; other metals their lit tone.
        spec: m.ramp === RAMPS.gold ? GOLD_SPEC : m.ramp.lit,
        specStrength: m.spec,
        side: owner,
        ownerRim,
        // The teal / magenta side light turns gold olive or pink: a hint on metals only.
        stageRim: stageRim * 0.35,
      });
    }
    case 'gem': {
      const ramp = slot === 'M_Gem_Rarity' ? rarityRamp(o.rarity) : (GEMS[slot] ?? RAMPS.gemMana);
      return createArcaneMaterial({
        ...common,
        family: 'gem',
        ramp,
        // Per-facet shading in the shader (no bands); the ramp is shadow / body / lit facet.
        core: ramp.mid,
        edge: ramp.lit,
        // Small inner glow for depth only: board gems do not bloom in the reference.
        glow: clampKnob(k.intensity, 0, 4, 0.1),
        stageRim: 0.15,
      });
    }
    case 'crystal': {
      const side = slotSide(slot);
      const color = slotColor(slot);
      const base = side ? '#FFFFFF' : SLOT_COLOR_HEX[color ?? 'Teal'];
      const edge = new Color(base).lerp(new Color('#FFFFFF'), 0.6);
      return createArcaneMaterial({
        ...common,
        family: 'crystal',
        ramp: { shadow: base, mid: base, lit: base },
        albedo: base,
        core: base,
        edge: hex(edge),
        glow: clampKnob(k.intensity, 0, 4, 1.6),
        side,
        sideTint: side !== null,
        stageRim: 0.25,
      });
    }
    case 'emissive': {
      const side = slotSide(slot);
      const color = slotColor(slot);
      const glowHex = side ? '#FFFFFF' : SLOT_COLOR_HEX[color ?? 'Teal'];
      const dark = hex(new Color(glowHex).multiplyScalar(0.3));
      const albedo = map ? (blenderColor ? hex(blenderColor) : '#FFFFFF') : blenderColor ? hex(blenderColor) : dark;
      return createArcaneMaterial({
        ...common,
        family: 'emissive',
        ramp: RAMPS.toon,
        albedo,
        map,
        emissive: glowHex,
        // A Blender texture also masks the glow (bright texels glow).
        emissiveMap: map,
        emissiveMask: o.emissiveMask ?? false,
        glow: clampKnob(k.intensity, 0, 4, 2),
        pulse: clampKnob(k.pulse, 0, 1, 0.35),
        side,
        sideTint: side !== null,
        stageRim: 0.4,
      });
    }
    case 'ley':
      return createArcaneMaterial({
        ...common,
        family: 'ley',
        side: slotSide(slot),
        glow: clampKnob(k.intensity, 0, 4, 1.6),
        stageRim: 0,
      });
    case 'glass': {
      const base = blenderColor ? hex(blenderColor) : COLORS.moonstone;
      return createArcaneMaterial({
        ...common,
        family: 'glass',
        ramp: { shadow: base, mid: base, lit: base },
        albedo: base,
        edge: hex(new Color(base).lerp(new Color('#FFFFFF'), 0.5)),
        stageRim: 0.8,
      });
    }
    case 'holo':
      break;
    case 'glow':
      return createGlowMaterial(blenderColor ? hex(blenderColor) : '#FFFFFF', { intensity: clampKnob(k.intensity, 0, 4, 1.5), map: map ?? undefined });
    case 'shadow':
      return createShadowMaterial({ map: map ?? undefined });
    case 'unlit':
      // Low tier: GLB faces (card trims, 666×1024) at most UNLIT_LOW_MAX on the long side.
      return new MeshBasicMaterial({
        name: slot,
        color: blenderColor ?? new Color('#FFFFFF'),
        map: map && lowTier() ? downscaleTexture(map, UNLIT_LOW_MAX) : map,
        vertexColors: o.vertexColors ?? false,
        side: o.doubleSided ? DoubleSide : FrontSide,
      });
    case 'cardBack':
      // Placeholder only: real backs come from src/scene/cardBacks (useCardBackMaterial).
      return new MeshBasicMaterial({ name: slot, color: map ? '#FFFFFF' : COLORS.deepViolet, map });
    case 'art':
      // GLB art parts carry glTF UVs (see artMaterial.ts `uvOrigin`).
      return createArtMaterial({ name: slot, uvOrigin: 'gltf' });
  }
  // M_Holo
  return createArcaneMaterial({
    ...common,
    family: 'holo',
    ramp: RAMPS.silver,
    map,
    glow: clampKnob(k.intensity, 0, 4, 1),
    side: owner,
    ownerRim,
    stageRim,
  });
}

/**
 * Runtime material of a slot. Unknown names fall back to `M_Toon` (warned once). Shared and
 * cached: do not mutate or dispose, except `M_Art` (a new per-instance material every call).
 */
export function materialForSlot(slotName: SlotName | string, opts: SlotMaterialOptions = {}): Material {
  let slot = slotOf(slotName);
  if (!slot) {
    if (!warned.has(slotName)) {
      warned.add(slotName);
      log.warn('materials', `unknown material slot "${slotName}", rendering as M_Toon`);
    }
    slot = 'M_Toon';
  }
  if (slot === 'M_Art') return build(slot, opts);
  const key = cacheKey(slot, opts);
  let material = cache.get(key);
  if (!material) {
    material = build(slot, opts);
    material.userData.slot = slot;
    cache.set(key, material);
  }
  return material;
}

/** Number of cached slot materials (perf panel). */
export function slotMaterialCount(): number {
  return cache.size;
}

/** Drops (and disposes) every cached slot material, e.g. after a context loss. */
export function clearSlotMaterials(): void {
  for (const m of cache.values()) m.dispose();
  cache.clear();
}

export interface ApplySlotOptions {
  side?: Side | null;
  /** Recolours `M_Gem_Rarity` (and `M_Frame` with `frameByRarity`). */
  rarity?: Rarity | null;
  frameByRarity?: boolean;
  /** Show the `__outline` hulls (quality tier). Default true. */
  outlines?: boolean;
  /** World thickness hint for the outline width (see outline.ts). */
  outlineThickness?: number;
  /** Mask of `M_Art` windows (token/hero: circle, card: roundRect). Default circle. */
  artShape?: ArtShape;
  /** Window aspect for rect art shapes. */
  artAspect?: number;
}

export interface PreparedParts {
  /** Every named node by glTF name (`token__frame`, `anchor__fx`, …). */
  nodes: Record<string, Object3D>;
  /** Anchors by short name (`anchor__attackGem` → `attackGem`). */
  anchors: Record<string, Object3D>;
  /** Meshes with their own art material (`M_Art` faces), in traversal order. */
  art: Array<Mesh<BufferGeometry, ArtMaterial>>;
  /** Outline hull meshes. */
  hulls: Mesh[];
}

const ANCHOR_PREFIX = 'anchor__';

function firstSlotUnder(node: Object3D | undefined): SlotName | null {
  let found: SlotName | null = null;
  node?.traverse((o) => {
    if (found || !(o as Mesh).isMesh) return;
    const m = (o as Mesh).material;
    const first = Array.isArray(m) ? m[0] : m;
    found = slotOf(first?.userData.slot ?? first?.name);
  });
  return found;
}

/**
 * Prepares a GLB scene IN PLACE (call it on a clone: `useModel` does). Materials of the file
 * are replaced, never disposed (they belong to the loader cache).
 */
export function applySlotMaterials(root: Object3D, opts: ApplySlotOptions = {}): PreparedParts {
  const nodes: Record<string, Object3D> = {};
  const anchors: Record<string, Object3D> = {};
  const art: PreparedParts['art'] = [];
  const hulls: Mesh[] = [];
  const pendingHulls: Mesh[] = [];

  root.traverse((o) => {
    if (o.name) nodes[o.name] = o;
    if (o.name.startsWith(ANCHOR_PREFIX)) anchors[o.name.slice(ANCHOR_PREFIX.length)] = o;
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name.endsWith(OUTLINE_SUFFIX) || mesh.parent?.name.endsWith(OUTLINE_SUFFIX)) {
      pendingHulls.push(mesh);
      return;
    }
    const geometry = mesh.geometry;
    const base = {
      side: opts.side ?? null,
      rarity: opts.rarity ?? null,
      frameByRarity: opts.frameByRarity ?? false,
      vertexColors: Boolean(geometry.getAttribute('color')),
      emissiveMask: Boolean(geometry.getAttribute('color_1')),
    };
    const convert = (m: Material): Material => {
      const slot = slotOf(m.name) ?? m.name;
      if (slot === 'M_Art') {
        const material = createArtMaterial({ name: 'M_Art', shape: opts.artShape ?? 'circle', aspect: opts.artAspect ?? 1, uvOrigin: 'gltf' });
        material.userData.slot = 'M_Art';
        return material;
      }
      const std = m as Material & { map?: Texture | null; color?: Color };
      return materialForSlot(slot, {
        ...base,
        map: std.map ?? null,
        color: std.color ?? null,
        extras: m.userData,
        doubleSided: m.side === DoubleSide,
      });
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material);
    if (!Array.isArray(mesh.material) && mesh.material.userData.slot === 'M_Art') art.push(mesh as Mesh<BufferGeometry, ArtMaterial>);
  });

  for (const hull of pendingHulls) {
    const hullName = hull.name.endsWith(OUTLINE_SUFFIX) ? hull.name : (hull.parent?.name ?? '');
    const part = nodes[hullName.slice(0, -OUTLINE_SUFFIX.length)];
    const slot = firstSlotUnder(part) ?? 'M_Toon';
    makeOutlineHull(hull, SLOT_SPECS[slot].outline, opts.outlineThickness ?? OUTLINE_THICKNESS);
    hull.renderOrder = part?.renderOrder ?? 0;
    hull.visible = opts.outlines ?? true;
    hulls.push(hull);
  }
  return { nodes, anchors, art, hulls };
}
