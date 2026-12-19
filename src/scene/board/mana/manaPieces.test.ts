// @vitest-environment node
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { OUTLINE_TAG } from '../../materials/outline';
import { COMPACT } from './manaLayout';
import { compactPlateGeometry, lockTexture, mergeByMaterial, padlockDistance } from './manaPieces';

function bounds(g: BufferGeometry) {
  g.computeBoundingBox();
  const box = g.boundingBox;
  if (!box) throw new Error('no bounds');
  return box;
}

describe('overload lock rune', () => {
  it('is a padlock: solid body and shackle, open keyhole and shackle hole', () => {
    expect(padlockDistance(0.2, -0.22)).toBeLessThan(0); // body
    expect(padlockDistance(0, 0.25)).toBeLessThan(0); // top of the shackle
    expect(padlockDistance(0, 0.15)).toBeGreaterThan(0); // inside the shackle
    expect(padlockDistance(0, -0.1)).toBeGreaterThan(0); // keyhole
    expect(padlockDistance(0.45, 0.45)).toBeGreaterThan(0); // outside
  });

  it('is generated once as a 64 px sRGB texture, transparent around the lock', () => {
    const texture = lockTexture();
    expect(lockTexture()).toBe(texture);
    expect(texture.image.width).toBe(64);
    expect(texture.colorSpace).toBe('srgb');
    const data = texture.image.data as Uint8Array;
    const alpha = (i: number, j: number) => data[(j * 64 + i) * 4 + 3];
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(63, 63)).toBe(0);
    expect(alpha(12, 14)).toBe(255); // lower-left of the body
  });
});

describe('compact plate', () => {
  it('fills exactly the COMPACT rect the layout places (bevel included)', () => {
    const { frame, panel } = compactPlateGeometry();
    const box = bounds(frame);
    expect(box.min.x).toBeCloseTo(COMPACT.minX, 3);
    expect(box.max.x).toBeCloseTo(COMPACT.maxX, 3);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo(COMPACT.height, 3);
    const inner = bounds(panel);
    expect(inner.min.x).toBeGreaterThan(box.min.x);
    expect(inner.max.x).toBeLessThan(box.max.x);
    expect(compactPlateGeometry().frame).toBe(frame);
  });
});

describe('mergeByMaterial', () => {
  function tray() {
    const gold = new MeshBasicMaterial();
    const enamel = new MeshBasicMaterial();
    const root = new Group();
    const a = new Mesh(new BoxGeometry(1, 1, 1), gold);
    a.position.x = 2;
    const b = new Mesh(new BoxGeometry(1, 1, 1), gold);
    const c = new Mesh(new BoxGeometry(1, 1, 1), enamel);
    const hull = new Mesh(new BoxGeometry(1.1, 1.1, 1.1), gold);
    hull.userData[OUTLINE_TAG] = true;
    const nested = new Group();
    nested.position.y = 3;
    nested.add(c);
    root.add(a, b, hull, nested);
    root.position.set(10, 0, 0);
    return { root, gold, enamel, a, b, c, hull };
  }

  it('merges into one mesh per material in the root frame and hides the originals, not the outline hull', () => {
    const { root, gold, enamel, a, b, c, hull } = tray();
    const merged = mergeByMaterial(root);
    expect(merged).not.toBeNull();
    const parts = merged?.parts ?? [];
    expect(parts.map((p) => p.material)).toEqual([gold, enamel]);
    const goldBox = bounds(parts[0].geometry);
    expect(goldBox.min.x).toBeCloseTo(-0.5, 6);
    expect(goldBox.max.x).toBeCloseTo(2.5, 6);
    expect(bounds(parts[1].geometry).min.y).toBeCloseTo(2.5, 6);
    expect([a.visible, b.visible, c.visible, hull.visible]).toEqual([false, false, false, true]);
  });

  it('undo disposes the merged geometry and shows the originals again', () => {
    const { root, a, b, c } = tray();
    const merged = mergeByMaterial(root);
    let disposed = 0;
    for (const p of merged?.parts ?? []) p.geometry.addEventListener('dispose', () => (disposed += 1));
    merged?.undo();
    expect(disposed).toBe(2);
    expect([a.visible, b.visible, c.visible]).toEqual([true, true, true]);
  });

  it('gives up (and changes nothing) when attribute layouts differ', () => {
    const { root, a, b } = tray();
    b.geometry.deleteAttribute('uv');
    expect(mergeByMaterial(root)).toBeNull();
    expect([a.visible, b.visible]).toEqual([true, true]);
  });
});
