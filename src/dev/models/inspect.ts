/**
 * Pure helpers of the model viewer (`?v2=1&dev=models`): URL options and what a loaded GLB
 * contains (triangles, outline hulls, slots, anchors). No React, unit-tested.
 */
import { Box3, Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { RARITIES, type Rarity, type Side } from '../../domain/types';
import { slotOf } from '../../scene/materials/slots';

export const VIEWS = ['orbit', 'front', 'game', 'top'] as const;
export type ViewName = (typeof VIEWS)[number];

export const MATERIAL_MODES = ['toon', 'gltf'] as const;
export type MaterialMode = (typeof MATERIAL_MODES)[number];

/** `auto` takes the rarity from the model id (`pieces.token.epic`), `none` = neutral gold. */
export const RARITY_OPTIONS = ['auto', 'none', ...RARITIES] as const;
export type RarityOption = (typeof RARITY_OPTIONS)[number];
export const SIDES: readonly Side[] = ['self', 'opponent'];

/** Card art shown on `M_Art` faces unless `art=<card key>` picks another (centred and colourful). */
export const SAMPLE_ART_KEY = 'fireElemental';

export interface ViewerOptions {
  model: string | null;
  view: ViewName;
  spin: boolean;
  mode: MaterialMode;
  outlines: boolean;
  anchors: boolean;
  wireframe: boolean;
  rarity: RarityOption;
  side: Side;
  /** Card key or asset name of the art shown in the art window (`art=battleMage`); null = the sample. */
  art: string | null;
  /** `ui=0` hides the panel (clean screenshots). */
  panel: boolean;
}

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const flag = (value: string | null, fallback: boolean): boolean => (value === null ? fallback : value !== '0' && value !== 'false');

/** `?v2=1&dev=models&model=pieces.token&view=game&spin=1&mode=gltf&rarity=epic&side=opponent&art=battleMage&outlines=0&anchors=0&wire=1&ui=0` */
export function parseViewerOptions(search: string): ViewerOptions {
  const q = new URLSearchParams(search);
  return {
    model: q.get('model'),
    view: pick(q.get('view'), VIEWS, 'orbit'),
    spin: flag(q.get('spin'), false),
    mode: pick(q.get('mode'), MATERIAL_MODES, 'toon'),
    outlines: flag(q.get('outlines'), true),
    anchors: flag(q.get('anchors'), true),
    wireframe: flag(q.get('wire'), false),
    rarity: pick(q.get('rarity'), RARITY_OPTIONS, 'auto'),
    side: pick(q.get('side'), SIDES, 'self'),
    art: q.get('art') || null,
    panel: flag(q.get('ui'), true),
  };
}

/** Writes the options back into a search string (keeps unrelated params such as `v2`, `dev`). */
export function formatViewerOptions(search: string, opts: ViewerOptions): string {
  const q = new URLSearchParams(search);
  const set = (key: string, value: string | null, fallback: string | null) => {
    if (value === null || value === fallback) q.delete(key);
    else q.set(key, value);
  };
  set('model', opts.model, null);
  set('view', opts.view, 'orbit');
  set('spin', opts.spin ? '1' : '0', '0');
  set('mode', opts.mode, 'toon');
  set('outlines', opts.outlines ? '1' : '0', '1');
  set('anchors', opts.anchors ? '1' : '0', '1');
  set('wire', opts.wireframe ? '1' : '0', '0');
  set('rarity', opts.rarity, 'auto');
  set('side', opts.side, 'self');
  set('art', opts.art, null);
  set('ui', opts.panel ? '1' : '0', '1');
  return `?${q.toString()}`;
}

/** Rarity to preview: explicit choice, or the rarity named in the model id / asset name. */
export function resolveRarity(option: RarityOption, ...names: (string | undefined)[]): Rarity | null {
  if (option === 'none') return null;
  if (option !== 'auto') return option;
  for (const name of names) {
    const hit = name?.split(/[.\-_]/).find((part): part is Rarity => (RARITIES as readonly string[]).includes(part));
    if (hit) return hit;
  }
  return null;
}

/** Pipeline metadata of a GLB (`scenes[0].extras.mysteria`, written by tools/blender/_lib). */
export interface GlbMeta {
  asset?: string;
  category?: string;
  budget?: number;
  nodePrefix?: string;
}

export function glbMeta(root: Object3D): GlbMeta {
  const meta = root.userData.mysteria as GlbMeta | undefined;
  return meta && typeof meta === 'object' ? meta : {};
}

export interface MaterialInfo {
  name: string;
  slot: string | null;
  meshes: number;
}

export interface AnchorInfo {
  name: string;
  position: [number, number, number];
}

export interface ModelInfo {
  triangles: number;
  outlineTriangles: number;
  meshes: number;
  outlineMeshes: string[];
  materials: MaterialInfo[];
  anchors: AnchorInfo[];
  size: [number, number, number];
  center: [number, number, number];
  minY: number;
  vertexColors: string[];
  meta: GlbMeta;
}

export const OUTLINE_SUFFIX = '__outline';
export const ANCHOR_PREFIX = 'anchor__';

export function triangleCount(geometry: BufferGeometry): number {
  const count = geometry.index ? geometry.index.count : (geometry.getAttribute('position')?.count ?? 0);
  return Math.floor(count / 3);
}

const materialsOf = (mesh: Mesh): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

/** Summarises a loaded GLB scene (world-space bounds, anchors, slot validity). */
export function inspectModel(root: Object3D): ModelInfo {
  root.updateWorldMatrix(true, true);
  let triangles = 0;
  let outlineTriangles = 0;
  let meshes = 0;
  const outlineMeshes: string[] = [];
  const materials = new Map<string, MaterialInfo>();
  const anchors: AnchorInfo[] = [];
  const vertexColors = new Set<string>();
  const box = new Box3();
  root.traverse((obj) => {
    if (obj.name.startsWith(ANCHOR_PREFIX)) {
      const p = obj.getWorldPosition(new Vector3());
      anchors.push({ name: obj.name, position: [p.x, p.y, p.z] });
    }
    if (!(obj instanceof Mesh)) return;
    const tris = triangleCount(obj.geometry);
    if (obj.name.endsWith(OUTLINE_SUFFIX) || obj.userData.outlineHull === true) {
      outlineTriangles += tris;
      outlineMeshes.push(obj.name);
      return;
    }
    meshes += 1;
    triangles += tris;
    box.expandByObject(obj);
    for (const key of Object.keys(obj.geometry.attributes)) if (key.startsWith('color')) vertexColors.add(key);
    const gltfNames = obj.userData.gltfMaterials as string[] | undefined;
    for (const name of gltfNames ?? materialsOf(obj).map((m) => m.name)) {
      const entry = materials.get(name) ?? {
        name,
        slot: slotOf(name),
        meshes: 0,
      };
      entry.meshes += 1;
      materials.set(name, entry);
    }
  });
  const size = box.isEmpty() ? new Vector3() : box.getSize(new Vector3());
  const center = box.isEmpty() ? new Vector3() : box.getCenter(new Vector3());
  return {
    triangles,
    outlineTriangles,
    meshes,
    outlineMeshes,
    materials: [...materials.values()].sort((a, b) => a.name.localeCompare(b.name)),
    anchors: anchors.sort((a, b) => a.name.localeCompare(b.name)),
    size: [size.x, size.y, size.z],
    center: [center.x, center.y, center.z],
    minY: box.isEmpty() ? 0 : box.min.y,
    vertexColors: [...vertexColors].sort(),
    meta: glbMeta(root),
  };
}

/** Model ids grouped by set (`pieces.token` → `pieces`), sorted. */
export function groupBySet(ids: readonly string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const id of [...ids].sort()) {
    const set = id.includes('.') ? id.slice(0, id.indexOf('.')) : '(other)';
    groups.set(set, [...(groups.get(set) ?? []), id]);
  }
  return [...groups.entries()];
}
