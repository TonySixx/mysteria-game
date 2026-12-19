import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Vector3, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng } from '../../../core/rng';

/** Chunk kinds written to `aInfo.y`. */
export const CHUNK_ART = 0;
export const CHUNK_ROCK = 1;
/** Solid colour faces (gold frame, gems): the material's own colour. */
export const CHUNK_SOLID = 2;

const ROCK = new Color('#4B4374').convertSRGBToLinear();

export interface Polygon2 {
  x: number[];
  z: number[];
}

/** Clips a convex polygon to the half-plane closer to `a` than to `b` (Voronoi bisector). */
export function clipToBisector(poly: Polygon2, ax: number, az: number, bx: number, bz: number): Polygon2 {
  const nx = bx - ax;
  const nz = bz - az;
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const side = (x: number, z: number) => (x - mx) * nx + (z - mz) * nz; // <= 0 keeps
  const out: Polygon2 = { x: [], z: [] };
  const n = poly.x.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const sx = poly.x[i];
    const sz = poly.z[i];
    const ex = poly.x[j];
    const ez = poly.z[j];
    const ds = side(sx, sz);
    const de = side(ex, ez);
    if (ds <= 0) {
      out.x.push(sx);
      out.z.push(sz);
    }
    if ((ds <= 0) !== (de <= 0)) {
      const t = ds / (ds - de);
      out.x.push(sx + (ex - sx) * t);
      out.z.push(sz + (ez - sz) * t);
    }
  }
  return out;
}

/** Area-weighted centroid of a simple polygon. */
export function centroid(poly: Polygon2): { x: number; z: number; area: number } {
  let a = 0;
  let cx = 0;
  let cz = 0;
  const n = poly.x.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const cross = poly.x[i] * poly.z[j] - poly.x[j] * poly.z[i];
    a += cross;
    cx += (poly.x[i] + poly.x[j]) * cross;
    cz += (poly.z[i] + poly.z[j]) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) return { x: poly.x[0] ?? 0, z: poly.z[0] ?? 0, area: 0 };
  return { x: cx / (6 * a), z: cz / (6 * a), area: Math.abs(a) };
}

/** Voronoi cells of a disc (radius `r`, `segments`-gon) for `cells` seeded sites. */
export function fractureDisc(r: number, cells: number, seed: number, segments = 28): Polygon2[] {
  const rng = createRng(seed);
  const sites: Array<[number, number]> = [];
  // Rings of sites: a couple in the middle, the rest outside, jittered.
  for (let i = 0; i < cells; i += 1) {
    const ring = i < 3 ? 0.22 : i < 8 ? 0.55 : 0.82;
    const a = (i / cells) * Math.PI * 2 * 3.1 + rng.range(-0.3, 0.3);
    const rr = r * ring * rng.range(0.8, 1.15);
    sites.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const disc: Polygon2 = { x: [], z: [] };
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    disc.x.push(Math.cos(a) * r);
    disc.z.push(-Math.sin(a) * r); // counter-clockwise seen from above (+y)
  }
  const out: Polygon2[] = [];
  for (let i = 0; i < sites.length; i += 1) {
    let poly = disc;
    for (let j = 0; j < sites.length && poly.x.length >= 3; j += 1) {
      if (i !== j) poly = clipToBisector(poly, sites[i][0], sites[i][1], sites[j][0], sites[j][1]);
    }
    if (poly.x.length >= 3) out.push(poly);
  }
  return out;
}

/**
 * Procedural fallback shatter (used until the scene passes the `pieces.token.shatter`
 * template): Voronoi cells of the token disc, extruded to its height. Top faces carry the
 * art UVs (u = x, v = −z across the disc), sides and bottom are rock.
 */
export function proceduralShatterGeometry(radius: number, height: number, cells = 14, seed = 7): BufferGeometry {
  const polys = fractureDisc(radius, cells, seed);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const center: number[] = [];
  const info: number[] = [];
  const color: number[] = [];
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: { x: number; z: number }, id: number, kind: number) => {
    pos.push(x - c.x, y - height / 2, z - c.z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    center.push(c.x, height / 2, c.z);
    info.push(id, kind);
    color.push(ROCK.r, ROCK.g, ROCK.b);
  };
  const artU = (x: number) => x / (2 * radius) + 0.5;
  const artV = (z: number) => -z / (2 * radius) + 0.5;
  polys.forEach((poly, id) => {
    const c = centroid(poly);
    const n = poly.x.length;
    for (let i = 1; i < n - 1; i += 1) {
      // Top (art), fan from vertex 0.
      for (const k of [0, i, i + 1]) push(poly.x[k], height, poly.z[k], 0, 1, 0, artU(poly.x[k]), artV(poly.z[k]), c, id, CHUNK_ART);
      // Bottom (rock), reversed.
      for (const k of [0, i + 1, i]) push(poly.x[k], 0, poly.z[k], 0, -1, 0, 0, 0, c, id, CHUNK_ROCK);
    }
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      const ex = poly.x[j] - poly.x[i];
      const ez = poly.z[j] - poly.z[i];
      const len = Math.hypot(ex, ez) || 1;
      // Outward normal of a counter-clockwise (seen from +y) polygon edge.
      const nx = -ez / len;
      const nz = ex / len;
      const quad: Array<[number, number]> = [
        [i, 0],
        [j, 0],
        [j, height],
        [i, 0],
        [j, height],
        [i, height],
      ];
      for (const [k, y] of quad) push(poly.x[k], y, poly.z[k], nx, 0, nz, 0, 0, c, id, CHUNK_ROCK);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aCenter', new BufferAttribute(new Float32Array(center), 3));
  g.setAttribute('aInfo', new BufferAttribute(new Float32Array(info), 2));
  g.setAttribute('aColor', new BufferAttribute(new Float32Array(color), 3));
  return g;
}

/** Face kind by material slot (`M_Art`, `M_Rock`, anything else = solid colour: frame, gold, gems). */
function kindOf(material: Material): number {
  const slot = String((material.userData as { slot?: string }).slot ?? material.name);
  if (slot === 'M_Art' || slot.startsWith('M_Art')) return CHUNK_ART;
  if (slot.includes('Rock')) return CHUNK_ROCK;
  return CHUNK_SOLID;
}

/**
 * Bakes the `pieces.token.shatter` GLB scene (nodes `token-shatter__chunkNN`,
 * `__gemAttack`, `__gemHealth`; node origin = chunk centre; art faces keep the token UV0,
 * interior faces use the `M_Rock` slot) into one geometry with the shatter attributes.
 * Returns null when the scene has no chunk nodes.
 */
export function bakeShatterTemplate(root: Object3D): BufferGeometry | null {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const chunks: Object3D[] = [];
  root.traverse((o) => {
    if (/token-shatter__(chunk\d+|gemAttack|gemHealth)$/.test(o.name)) chunks.push(o);
  });
  if (chunks.length === 0) return null;
  const parts: BufferGeometry[] = [];
  const centre = new Vector3();
  const m = new Matrix4();
  chunks.forEach((node, id) => {
    centre.setFromMatrixPosition(m.multiplyMatrices(toRoot, node.matrixWorld));
    node.traverse((o) => {
      const mesh = o as Mesh;
      // Outline hulls of a prepared instance (`__outline`) are not chunk surfaces.
      if (!mesh.isMesh || o.name.endsWith('__outline')) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      src.applyMatrix4(m.multiplyMatrices(toRoot, mesh.matrixWorld));
      src.translate(-centre.x, -centre.y, -centre.z);
      const count = src.getAttribute('position').count;
      const groups = src.groups.length > 0 ? src.groups : [{ start: 0, count, materialIndex: 0 }];
      const info = new Float32Array(count * 2);
      const color = new Float32Array(count * 3);
      const cen = new Float32Array(count * 3);
      for (const group of groups) {
        const mat = materials[group.materialIndex ?? 0] ?? materials[0];
        const kind = kindOf(mat);
        const c = kind === CHUNK_ROCK ? ROCK : ((mat as Material & { color?: Color }).color ?? ROCK);
        for (let v = group.start; v < Math.min(count, group.start + group.count); v += 1) {
          info[v * 2] = id;
          info[v * 2 + 1] = kind;
          color[v * 3] = c.r;
          color[v * 3 + 1] = c.g;
          color[v * 3 + 2] = c.b;
        }
      }
      for (let v = 0; v < count; v += 1) {
        cen[v * 3] = centre.x;
        cen[v * 3 + 1] = centre.y;
        cen[v * 3 + 2] = centre.z;
      }
      const g = new BufferGeometry();
      g.setAttribute('position', src.getAttribute('position'));
      g.setAttribute('normal', src.getAttribute('normal') ?? new BufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('uv', src.getAttribute('uv') ?? new BufferAttribute(new Float32Array(count * 2), 2));
      g.setAttribute('aCenter', new BufferAttribute(cen, 3));
      g.setAttribute('aInfo', new BufferAttribute(info, 2));
      g.setAttribute('aColor', new BufferAttribute(color, 3));
      parts.push(g);
      src.dispose();
    });
  });
  const merged = parts.length > 0 ? mergeGeometries(parts) : null;
  for (const p of parts) p.dispose();
  return merged;
}
