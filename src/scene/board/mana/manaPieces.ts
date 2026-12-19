/**
 * Code-made parts of the mana bars (built once, shared): the overload lock rune texture, the
 * compact plate (gold pill + enamel panel, the tray's language at one socket) and the tray
 * merged into one mesh per material (5 → 3 draw calls with its outline hull).
 */
import {
  DataTexture,
  ExtrudeGeometry,
  LinearFilter,
  Matrix4,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  type BufferGeometry,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OUTLINE_TAG } from '../../materials/outline';
import { COMPACT } from './manaLayout';

let lock: DataTexture | null = null;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function sdBox(px: number, py: number, hx: number, hy: number, r = 0): number {
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Signed distance to the padlock (unit square, y up): body, shackle, keyhole cut out. */
export function padlockDistance(x: number, y: number): number {
  const body = sdBox(x, y + 0.13, 0.3, 0.2, 0.07);
  // Shackle: half ring over the body plus its two legs.
  const cy = 0.08;
  const ring = y >= cy ? Math.abs(Math.hypot(x, y - cy) - 0.17) - 0.05 : Infinity;
  const legs = Math.min(sdBox(x - 0.17, y - (cy - 0.04), 0.05, 0.04), sdBox(x + 0.17, y - (cy - 0.04), 0.05, 0.04));
  const keyhole = Math.min(Math.hypot(x, y + 0.1) - 0.055, sdBox(x, y + 0.18, 0.025, 0.08));
  return Math.max(Math.min(body, ring, legs), -keyhole);
}

/**
 * The overload rune: a padlock in warm orange with the style bible's dark ink outline (sRGB,
 * 64 px, generated once; no file, no request).
 */
export function lockTexture(): DataTexture {
  if (lock) return lock;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const ink = [0x1a, 0x12, 0x40];
  const top = [0xff, 0xc4, 0x6b];
  const bottom = [0xe8, 0x5a, 0x2a];
  const px = 1 / size;
  const outline = 0.075;
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const x = (i + 0.5) / size - 0.5;
      const y = (j + 0.5) / size - 0.5;
      const d = padlockDistance(x, y);
      const fill = clamp01(0.5 - d / px);
      const cover = clamp01(0.5 - (d - outline) / px);
      const k = clamp01((y + 0.35) / 0.7);
      const o = (j * size + i) * 4;
      for (let c = 0; c < 3; c += 1) {
        const body = bottom[c] + (top[c] - bottom[c]) * k;
        data[o + c] = Math.round(ink[c] + (body - ink[c]) * fill);
      }
      data[o + 3] = Math.round(cover * 255);
    }
  }
  lock = new DataTexture(data, size, size, RGBAFormat);
  lock.colorSpace = SRGBColorSpace;
  lock.magFilter = LinearFilter;
  lock.minFilter = LinearFilter;
  lock.needsUpdate = true;
  return lock;
}

let quad: PlaneGeometry | null = null;

/** Unit quad facing +Z (glow halos, lock runes). */
export function unitQuad(): PlaneGeometry {
  quad ??= new PlaneGeometry(1, 1);
  return quad;
}

function pill(minX: number, maxX: number, minY: number, maxY: number): Shape {
  const r = (maxY - minY) / 2;
  const s = new Shape();
  s.moveTo(minX + r, minY);
  s.lineTo(maxX - r, minY);
  s.absarc(maxX - r, minY + r, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(minX + r, maxY);
  s.absarc(minX + r, minY + r, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  return s;
}

/** Rim width of the tray's gold frame (enamel panel inset), model units. */
const RIM = 0.07;
/** The frame's bevel grows the extruded outline by this much; the outline is inset to match. */
const BEVEL = 0.015;
let compact: { frame: BufferGeometry; panel: BufferGeometry } | null = null;

/**
 * Compact plate: gold pill frame (front at z 0.08 like the tray) and its enamel panel at z 0.04,
 * bevel included exactly within `COMPACT` (the layout's rect).
 */
export function compactPlateGeometry(): { frame: BufferGeometry; panel: BufferGeometry } {
  if (compact) return compact;
  const outer = pill(COMPACT.minX + BEVEL, COMPACT.maxX - BEVEL, BEVEL, COMPACT.height - BEVEL);
  outer.holes.push(pill(COMPACT.minX + RIM, COMPACT.maxX - RIM, RIM, COMPACT.height - RIM));
  const frame = new ExtrudeGeometry(outer, { depth: 0.05, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 2, curveSegments: 10 });
  frame.translate(0, 0, BEVEL);
  frame.computeVertexNormals();
  const panel = new ShapeGeometry(pill(COMPACT.minX + RIM - 0.01, COMPACT.maxX - RIM + 0.01, RIM - 0.01, COMPACT.height - RIM + 0.01), 10);
  panel.translate(0, 0, 0.04);
  compact = { frame, panel };
  return compact;
}

export interface MergedPart {
  geometry: BufferGeometry;
  material: Material;
}

/**
 * Merges every non-outline mesh under `root` into one geometry per material and hides the
 * originals (outline hulls stay: the quality tier toggles them). Returns the merged parts (owned
 * by the caller: dispose their geometry) and an `undo` that disposes them and shows the
 * originals again; null when the meshes cannot be merged (attribute layouts differ) and the
 * originals keep rendering.
 */
export function mergeByMaterial(root: Object3D): { parts: MergedPart[]; undo: () => void } | null {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<Material, { geometries: BufferGeometry[]; meshes: Mesh[] }>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !mesh.visible || mesh.userData[OUTLINE_TAG] || Array.isArray(mesh.material)) return;
    const material = mesh.material as Material;
    let group = groups.get(material);
    if (!group) {
      group = { geometries: [], meshes: [] };
      groups.set(material, group);
    }
    const g = mesh.geometry.clone();
    g.applyMatrix4(new Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld));
    group.geometries.push(g);
    group.meshes.push(mesh);
  });
  const parts: MergedPart[] = [];
  for (const [material, group] of groups) {
    const geometry = group.geometries.length === 1 ? group.geometries[0] : mergeGeometries(group.geometries, false);
    if (!geometry) {
      for (const g of group.geometries) g.dispose();
      for (const p of parts) p.geometry.dispose();
      return null;
    }
    if (geometry !== group.geometries[0]) for (const g of group.geometries) g.dispose();
    parts.push({ geometry, material });
  }
  const hidden: Mesh[] = [];
  for (const group of groups.values()) for (const mesh of group.meshes) if (mesh.visible) hidden.push(mesh);
  for (const mesh of hidden) mesh.visible = false;
  const undo = () => {
    for (const p of parts) p.geometry.dispose();
    for (const mesh of hidden) mesh.visible = true;
  };
  return { parts, undo };
}
