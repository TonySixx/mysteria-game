import { AdditiveBlending, Color, Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4, type Camera, type IUniform, type Object3D } from 'three';
import { getCardBack } from './registry';
import type { CardBackRef } from './catalog';
import type { CardBackDef, CardBackTextureSize, Hex } from './types';
import { acquireNoise, acquireTexture, blankMaskTexture, placeholderTexture, type TextureHandle } from './textures';
import vertexShader from './shaders/cardBack.vert.glsl?raw';
import fragmentShader from './shaders/cardBack.frag.glsl?raw';
import auraVertexShader from './shaders/cardBackAura.vert.glsl?raw';
import auraFragmentShader from './shaders/cardBackAura.frag.glsl?raw';

/**
 * Card-back materials (ARCHITECTURE §10.5, WP-ASSET-CARDBACKS). One shared `ShaderMaterial` per
 * (design, texture size, motion mode): ten opponent cards with the same back cost one program and
 * one set of textures. Use `useCardBackMaterial` in React; this module is the imperative core.
 *
 * Modes:
 *   full  - everything the rarity has, animated (medium/high tier, motion allowed)
 *   still - same look frozen at a chosen moment (reduced motion, static previews); view-angle
 *           effects (parallax, foil, glint) still follow the card because they are not motion
 *   low   - painted albedo only (low tier): no masks, no noise, no per-pixel effects
 */
export type CardBackMode = 'full' | 'still' | 'low';

/** Shared clock: every animated back reads it; `tickCardBacks` advances it once per frame. */
const sharedTime: IUniform<number> = { value: 0 };

/** Moment the `still` mode freezes at: glow near its peak, motes spread out. */
export const STILL_TIME = 2.35;

let timeOverride: ((elapsedSeconds: number) => number) | null = null;

export function tickCardBacks(elapsedSeconds: number): void {
  sharedTime.value = timeOverride ? timeOverride(elapsedSeconds) : elapsedSeconds;
}

/** Dev tools only: remap the shared clock (freeze at a moment, slow motion). Null restores it. */
export function setCardBackTimeOverride(fn: ((elapsedSeconds: number) => number) | null): void {
  timeOverride = fn;
}

const linear = (hex: Hex): Color => new Color(hex);
const v3 = (hex: Hex): Vector3 => {
  const c = linear(hex);
  return new Vector3(c.r, c.g, c.b);
};

interface Built {
  material: ShaderMaterial;
  handles: TextureHandle[];
}

/** Defines + uniforms for one design in one mode. Exported for tests. */
export function shaderSetup(def: CardBackDef, mode: CardBackMode): { defines: Record<string, string>; features: string[] } {
  const look = def.look;
  const defines: Record<string, string> = {};
  if (mode === 'low' || !def.textures.mask) return { defines, features: [] };
  defines.HAS_MASK = '';
  if (look.pulse) defines.PULSE = '';
  if (look.pulse?.twinkle) defines.TWINKLE = '';
  if (look.wave) defines.WAVE = '';
  if (look.sweep) defines.SWEEP = '';
  if (look.glint > 0) defines.GLINT = '';
  if (look.flow) {
    defines.FLOW = '';
    if (look.flow.mode === 'rise') defines.FLOW_RISE = '';
  }
  if (look.field) {
    defines.FIELD = '';
    if (look.field.mode === 'flame') defines.FIELD_FLAME = '';
  }
  if (look.motes) defines.MOTES = '';
  if (look.foil) defines.FOIL = '';
  if (look.rim) defines.RIM = '';
  return { defines, features: Object.keys(defines).sort() };
}

function build(def: CardBackDef, size: CardBackTextureSize, mode: CardBackMode): Built {
  const look = def.look;
  const { defines } = shaderSetup(def, mode);
  const handles: TextureHandle[] = [];
  // 512 px = match size (hand, opponent hand, deck): many backs on screen at once, so the
  // energy layers move slower and the flow is dimmer than in the 1024 px showcase.
  const calm = size === 512 ? 0.6 : 1;
  const uniforms: Record<string, IUniform> = {
    uAlbedo: { value: placeholderTexture() },
    uTime: mode === 'full' ? sharedTime : { value: STILL_TIME },
    // Per-card phase (see the vertex shader); still frames keep the authored STILL_TIME look.
    uPhase: { value: mode === 'full' ? 1 : 0 },
    uGlow: { value: v3(look.glow) },
    uGlowLevel: { value: look.glowLevel },
    uCap: { value: look.cap ?? 4 },
    uCenter: { value: new Vector2(look.center[0], look.center[1]) },
  };

  const albedo = acquireTexture(def.textures.albedo[size], 'albedo');
  handles.push(albedo);
  albedo.onLoad((t) => {
    uniforms.uAlbedo.value = t;
  });

  if ('HAS_MASK' in defines && def.textures.mask) {
    uniforms.uMask = { value: blankMaskTexture() };
    const mask = acquireTexture(def.textures.mask, 'mask');
    handles.push(mask);
    mask.onLoad((t) => {
      uniforms.uMask.value = t;
    });
  }
  if ('FLOW' in defines || 'FIELD' in defines || 'TWINKLE' in defines) {
    const noise = acquireNoise();
    handles.push(noise);
    uniforms.uNoise = { value: noise.texture };
  }
  if (look.pulse) uniforms.uPulse = { value: new Vector3(look.pulse.speed, look.pulse.amount, look.pulse.twinkle ?? 0) };
  if (look.wave) {
    uniforms.uWaveColor = { value: v3(look.wave.color) };
    uniforms.uWave = {
      value: new Vector4(look.wave.speed, look.wave.spacing, look.wave.direction === 'out' ? 1 : -1, look.wave.strength),
    };
  }
  if (look.sweep) {
    uniforms.uSweepColor = { value: v3(look.sweep.color) };
    uniforms.uSweep = { value: new Vector4(look.sweep.inner, look.sweep.outer, look.sweep.speed, look.sweep.strength) };
  }
  if (look.glint > 0) uniforms.uGlint = { value: look.glint };
  if (look.flow) {
    uniforms.uFlowColor = { value: v3(look.flow.color) };
    uniforms.uFlowColor2 = { value: v3(look.flow.color2) };
    uniforms.uFlow = { value: new Vector3(look.flow.speed * calm, look.flow.scale, look.flow.strength * calm) };
  }
  if (look.field) {
    uniforms.uField0 = { value: v3(look.field.colors[0]) };
    uniforms.uField1 = { value: v3(look.field.colors[1]) };
    uniforms.uField2 = { value: v3(look.field.colors[2]) };
    uniforms.uField = { value: new Vector4(look.field.depth, look.field.speed * calm, look.field.scale, look.field.strength) };
    uniforms.uFieldStars = { value: look.field.stars };
  }
  if (look.motes) {
    uniforms.uMoteColor = { value: v3(look.motes.color) };
    uniforms.uMotes = { value: new Vector4(look.motes.density, look.motes.speed * calm, look.motes.size, look.motes.where === 'window' ? 1 : 0) };
    uniforms.uMoteDir = { value: new Vector2(look.motes.direction[0], look.motes.direction[1]) };
  }
  if (look.foil) uniforms.uFoil = { value: new Vector2(look.foil.strength, look.foil.spill) };
  if (look.rim) {
    uniforms.uRimColor = { value: v3(look.rim.color) };
    uniforms.uRim = { value: look.rim.strength };
  }

  const material = new ShaderMaterial({
    name: `cardBack:${def.slug}:${size}:${mode}`,
    uniforms,
    defines,
    vertexShader,
    fragmentShader,
    // One tone curve for the whole scene on every tier (renderer on low, post pass otherwise).
    toneMapped: true,
  });
  return { material, handles };
}

interface MaterialEntry extends Built {
  refs: number;
  disposeTimer: ReturnType<typeof setTimeout> | null;
}

const DISPOSE_DELAY_MS = 4000;
const materials = new Map<string, MaterialEntry>();

export interface CardBackMaterialOptions {
  size?: CardBackTextureSize;
  mode?: CardBackMode;
}

function keyOf(def: CardBackDef, size: CardBackTextureSize, mode: CardBackMode): string {
  // Static designs look identical in every mode except low (same shader, no time).
  const effective = mode === 'full' && !def.animated ? 'still' : mode;
  return `${def.slug}|${size}|${effective}`;
}

function entryFor(def: CardBackDef, size: CardBackTextureSize, mode: CardBackMode): [string, MaterialEntry] {
  const key = keyOf(def, size, mode);
  let entry = materials.get(key);
  if (!entry) {
    const effectiveMode = key.endsWith('|low') ? 'low' : key.endsWith('|still') ? 'still' : 'full';
    entry = { ...build(def, size, effectiveMode), refs: 0, disposeTimer: null };
    materials.set(key, entry);
  }
  return [key, entry];
}

/**
 * The shared material for a back without taking a reference (render paths). Pair it with
 * `retainCardBackMaterial` in an effect so it is not disposed while shown.
 */
export function peekCardBackMaterial(ref: CardBackRef, opts: CardBackMaterialOptions = {}): ShaderMaterial {
  const def = getCardBack(ref);
  return entryFor(def, opts.size ?? 512, opts.mode ?? 'full')[1].material;
}

export interface CardBackMaterialHandle {
  readonly material: ShaderMaterial;
  readonly def: CardBackDef;
  release(): void;
}

/** Takes a reference on the shared material; `release()` when the mesh goes away. */
export function retainCardBackMaterial(ref: CardBackRef, opts: CardBackMaterialOptions = {}): CardBackMaterialHandle {
  const def = getCardBack(ref);
  const [key, entry] = entryFor(def, opts.size ?? 512, opts.mode ?? 'full');
  entry.refs += 1;
  if (entry.disposeTimer) {
    clearTimeout(entry.disposeTimer);
    entry.disposeTimer = null;
  }
  let released = false;
  return {
    material: entry.material,
    def,
    release() {
      if (released) return;
      released = true;
      entry.refs -= 1;
      if (entry.refs > 0) return;
      entry.disposeTimer = setTimeout(() => {
        if (entry.refs > 0 || materials.get(key) !== entry) return;
        entry.material.dispose();
        for (const h of entry.handles) h.release();
        materials.delete(key);
      }, DISPOSE_DELAY_MS);
    },
  };
}

/** Starts loading the textures of these backs (pack opening, match start) for a few seconds. */
export function preloadCardBacks(refs: readonly CardBackRef[], size: CardBackTextureSize = 512, mode: CardBackMode = 'full'): void {
  for (const ref of refs) retainCardBackMaterial(ref, { size, mode }).release();
}

/** What `prewarmCardBacks` needs from the renderer (three's `WebGLRenderer.compileAsync`). */
export interface CardBackCompiler {
  compileAsync(scene: Object3D, camera: Camera): Promise<unknown>;
}

/**
 * Builds and compiles the back (and aura) programs of these backs before they are first shown
 * (match load, pack opening), so the first frame does not stall on shader compilation. Pass the
 * same size/mode the cards will use (`useCardBackMode`: low tier → 'low' at 512, reduced motion →
 * 'still'). Keeps the materials alive until the returned release function is called.
 */
export async function prewarmCardBacks(
  renderer: CardBackCompiler,
  camera: Camera,
  refs: readonly CardBackRef[],
  opts: CardBackMaterialOptions = {},
): Promise<() => void> {
  const mode = opts.mode ?? 'full';
  const scene = new Scene();
  const geometry = new PlaneGeometry(1, 1);
  const releases: (() => void)[] = [];
  const added = new Set<string>();
  for (const ref of refs) {
    const handle = retainCardBackMaterial(ref, opts);
    releases.push(() => handle.release());
    if (added.has(handle.material.uuid)) continue;
    added.add(handle.material.uuid);
    scene.add(new Mesh(geometry, handle.material));
    const aura = retainAuraMaterial(handle.def, mode);
    releases.push(() => aura.release());
    const auraMaterial = peekAuraMaterial(handle.def, mode);
    if (auraMaterial) scene.add(new Mesh(geometry, auraMaterial));
  }
  try {
    await renderer.compileAsync(scene, camera);
  } finally {
    geometry.dispose();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const r of releases) r();
  };
}

/** Live shared materials (dev gallery stats). */
export function cardBackMaterialStats(): { materials: number; inUse: number } {
  let inUse = 0;
  for (const e of materials.values()) if (e.refs > 0) inUse += 1;
  return { materials: materials.size, inUse };
}

// ----------------------------------------------------------------------------- aura

/** Extra margin of the aura quad around the card on each side (world units). */
export const AURA_MARGIN = 0.32;

interface AuraEntry {
  material: ShaderMaterial;
  noise: TextureHandle;
  refs: number;
  disposeTimer: ReturnType<typeof setTimeout> | null;
}

const auras = new Map<string, AuraEntry>();

function auraEntry(def: CardBackDef, mode: CardBackMode): [string, AuraEntry] | null {
  const aura = def.look.aura;
  if (!aura || mode === 'low') return null;
  const key = `${def.slug}|${mode}`;
  let entry = auras.get(key);
  if (!entry) {
    const noise = acquireNoise();
    const material = new ShaderMaterial({
      name: `cardBackAura:${def.slug}`,
      uniforms: {
        uTime: mode === 'full' ? sharedTime : { value: STILL_TIME },
        uColor: { value: v3(aura.color) },
        uColor2: { value: v3(aura.color2) },
        uStrength: { value: aura.strength },
        uSize: { value: new Vector2(1.5 + AURA_MARGIN * 2, 2.1 + AURA_MARGIN * 2) },
        uNoise: { value: noise.texture },
      },
      vertexShader: auraVertexShader,
      fragmentShader: auraFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: true,
    });
    entry = { material, noise, refs: 0, disposeTimer: null };
    auras.set(key, entry);
  }
  return [key, entry];
}

/** Additive aura material for `<CardBackAura>` without a reference; null when the design has none. */
export function peekAuraMaterial(def: CardBackDef, mode: CardBackMode): ShaderMaterial | null {
  return auraEntry(def, mode)?.[1].material ?? null;
}

/** Takes a reference on the aura material (pair with `peekAuraMaterial` in an effect). */
export function retainAuraMaterial(def: CardBackDef, mode: CardBackMode): { release(): void } {
  const found = auraEntry(def, mode);
  if (!found) return { release: () => undefined };
  const [key, e] = found;
  e.refs += 1;
  if (e.disposeTimer) {
    clearTimeout(e.disposeTimer);
    e.disposeTimer = null;
  }
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      e.refs -= 1;
      if (e.refs > 0) return;
      e.disposeTimer = setTimeout(() => {
        if (e.refs > 0 || auras.get(key) !== e) return;
        e.material.dispose();
        e.noise.release();
        auras.delete(key);
      }, DISPOSE_DELAY_MS);
    },
  };
}
