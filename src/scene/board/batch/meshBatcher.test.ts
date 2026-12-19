import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, Vector3, type InstancedMesh } from 'three';
import { BATCHED_SOURCE_LAYER, MeshBatcher } from './meshBatcher';

const geometry = new BoxGeometry();
const material = new MeshBasicMaterial();

function token(x: number): { root: Group; part: Mesh } {
  const root = new Group();
  const part = new Mesh(geometry, material);
  part.position.set(0, 0.5, 0);
  root.add(part);
  root.position.x = x;
  return { root, part };
}

const instanced = (b: MeshBatcher) => b.root.children[0] as InstancedMesh;
const xAt = (mesh: InstancedMesh, i: number) => {
  const m = new Matrix4();
  mesh.getMatrixAt(i, m);
  return new Vector3().setFromMatrixPosition(m).x;
};

describe('MeshBatcher (review M7: shared model parts in one draw)', () => {
  it('draws the same part of many tokens with one instanced mesh, following each token', () => {
    const b = new MeshBatcher();
    const tokens = [token(-2), token(0), token(3)];
    const owners = tokens.map((t) => {
      const o = b.owner();
      b.register(o, t.root);
      return o;
    });
    expect(b.drawCount).toBe(1);
    expect(tokens[0].part.layers.mask).toBe(1 << BATCHED_SOURCE_LAYER);
    tokens.forEach((t, i) => b.write(owners[i], t.root));
    const mesh = instanced(b);
    expect(mesh.count).toBe(3);
    expect(xAt(mesh, 2)).toBeCloseTo(3);
    tokens[2].root.position.x = 5;
    b.write(owners[2], tokens[2].root);
    expect(xAt(mesh, 2)).toBeCloseTo(5);
  });

  it('hides invisible parts, swap-removes on unmount and restores the source', () => {
    const b = new MeshBatcher();
    const a = token(1);
    const c = token(7);
    const oa = b.owner();
    const oc = b.owner();
    const offA = b.register(oa, a.root);
    b.register(oc, c.root);
    a.part.visible = false;
    b.write(oa, a.root);
    b.write(oc, c.root);
    const mesh = instanced(b);
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    expect(m.determinant()).toBe(0);
    offA();
    expect(mesh.count).toBe(1);
    expect(xAt(mesh, 0)).toBeCloseTo(7);
    expect(a.part.layers.mask).toBe(1);
  });

  it('grows past its first capacity', () => {
    const b = new MeshBatcher();
    for (let i = 0; i < 20; i += 1) {
      const t = token(i);
      const o = b.owner();
      b.register(o, t.root);
      b.write(o, t.root);
    }
    expect(instanced(b).count).toBe(20);
    expect(xAt(instanced(b), 19)).toBeCloseTo(19);
    expect(b.drawCount).toBe(1);
  });
});
