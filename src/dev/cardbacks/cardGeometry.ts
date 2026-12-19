import { BufferGeometry, Float32BufferAttribute } from 'three';
import { CARD } from '../../scene/layout/dimensions';

/**
 * Stand-in for the `pieces.card` GLB in the card-back gallery while it is not registered:
 * the same rounded slab (1.5 × 2.1 × 0.03, corner 0.09), front +Z, back −Z, groups
 * 0 = front, 1 = back (`M_CardBack` contract: UV0 0..1 over the back in glTF convention, upright and not mirrored
 * when seen from behind), 2 = edge.
 */
export function createCardGeometry(segments = 8): BufferGeometry {
  const w = CARD.width;
  const h = CARD.height;
  const r = CARD.cornerRadius;
  const t = CARD.thickness / 2;
  const outline: [number, number, number, number][] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
    [w / 2 - r, -h / 2 + r, (3 * Math.PI) / 2],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= segments; i++) {
      const a = a0 + (i / segments) * (Math.PI / 2);
      outline.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  }
  const n = outline.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const groups: { start: number; count: number; materialIndex: number }[] = [];

  const cap = (z: number, nz: number, mirror: boolean) => {
    const start = index.length;
    const base = pos.length / 3;
    pos.push(0, 0, z);
    nor.push(0, 0, nz);
    uv.push(0.5, 0.5);
    for (const [x, y] of outline) {
      pos.push(x, y, z);
      nor.push(0, 0, nz);
      uv.push(mirror ? 0.5 - x / w : 0.5 + x / w, 0.5 - y / h); // glTF convention: v grows down
    }
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i;
      const b = base + 1 + ((i + 1) % n);
      if (nz > 0) index.push(base, a, b);
      else index.push(base, b, a);
    }
    groups.push({ start, count: index.length - start, materialIndex: groups.length });
  };
  cap(t, 1, false);
  cap(-t, -1, true);

  const start = index.length;
  const base = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const [x, y, nx, ny] = outline[i];
    pos.push(x, y, t, x, y, -t);
    nor.push(nx, ny, 0, nx, ny, 0);
    uv.push(i / n, 1, i / n, 0);
  }
  for (let i = 0; i < n; i++) {
    const a = base + i * 2;
    const b = base + ((i + 1) % n) * 2;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  groups.push({ start, count: index.length - start, materialIndex: 2 });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  for (const g of groups) geometry.addGroup(g.start, g.count, g.materialIndex);
  return geometry;
}
