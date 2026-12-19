import { Group, InstancedMesh, Matrix4, type BufferGeometry, type Material, type Mesh, type Object3D } from 'three';
import { isArtMaterial } from '../../materials/artMaterial';

/** Layer the batched source meshes move to: no camera renders it, their transforms still update. */
export const BATCHED_SOURCE_LAYER = 30;

const ZERO = new Matrix4().makeScale(0, 0, 0);
const START_CAPACITY = 16;

interface BatchGroup {
  geometry: BufferGeometry;
  material: Material;
  mesh: InstancedMesh;
  sources: Mesh[];
}

/** Meshes of one owner (a token) registered with the batcher. */
export interface BatchOwner {
  readonly sources: Set<Mesh>;
}

/**
 * Draws many copies of the same model parts in one call per (geometry, material): every token's
 * frame, gems, outlines and taunt shield share the slot materials, so 14 tokens × 9 parts become
 * one instanced draw per part (review M7, ≤ 200 draw calls at 7v7). The per-token model stays in
 * the scene graph for transforms, anchors and animation — only its batched meshes move to a
 * layer the camera does not render; per-instance materials (the card art) are left alone.
 *
 * Each owner writes its matrices after it moved this frame (`write`), so the batched parts never
 * lag a frame behind the art.
 */
export class MeshBatcher {
  readonly root = new Group();
  private readonly groups = new Map<string, BatchGroup>();
  private readonly where = new Map<Mesh, { group: BatchGroup; index: number }>();

  constructor() {
    this.root.name = 'board-batches';
  }

  owner(): BatchOwner {
    return { sources: new Set() };
  }

  /** Batches every shareable mesh under `tree` for `owner`. Returns the undo. */
  register(owner: BatchOwner, tree: Object3D): () => void {
    const added: Mesh[] = [];
    tree.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material) || isArtMaterial(mesh.material) || this.where.has(mesh)) return;
      if ((mesh as Partial<InstancedMesh>).isInstancedMesh) return;
      this.add(mesh);
      owner.sources.add(mesh);
      added.push(mesh);
    });
    return () => {
      for (const mesh of added) {
        owner.sources.delete(mesh);
        this.remove(mesh);
      }
    };
  }

  /**
   * Copies the owner's world matrices into the batches. Call after its transforms changed this
   * frame; `top` is the highest node whose transform changed (updated with its subtree).
   */
  write(owner: BatchOwner, top: Object3D): void {
    if (owner.sources.size === 0) return;
    top.updateWorldMatrix(true, true);
    for (const mesh of owner.sources) {
      const at = this.where.get(mesh);
      if (!at) continue;
      at.group.mesh.setMatrixAt(at.index, shown(mesh, top) ? mesh.matrixWorld : ZERO);
      at.group.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Number of instanced draws (tests, perf readout). */
  get drawCount(): number {
    let n = 0;
    for (const g of this.groups.values()) if (g.sources.length > 0) n += 1;
    return n;
  }

  dispose(): void {
    for (const g of this.groups.values()) {
      for (const mesh of g.sources) mesh.layers.set(0);
      g.mesh.removeFromParent();
      g.mesh.dispose();
    }
    this.groups.clear();
    this.where.clear();
  }

  private add(mesh: Mesh): void {
    const key = `${mesh.geometry.uuid}|${(mesh.material as Material).uuid}`;
    let group = this.groups.get(key);
    if (!group) {
      group = { geometry: mesh.geometry, material: mesh.material as Material, mesh: this.instanced(mesh.geometry, mesh.material as Material, START_CAPACITY, mesh.renderOrder), sources: [] };
      this.groups.set(key, group);
      this.root.add(group.mesh);
    }
    if (group.sources.length >= group.mesh.instanceMatrix.count) this.grow(group);
    const index = group.sources.length;
    group.sources.push(mesh);
    group.mesh.count = group.sources.length;
    group.mesh.setMatrixAt(index, ZERO);
    group.mesh.instanceMatrix.needsUpdate = true;
    this.where.set(mesh, { group, index });
    mesh.layers.set(BATCHED_SOURCE_LAYER);
  }

  private remove(mesh: Mesh): void {
    const at = this.where.get(mesh);
    if (!at) return;
    this.where.delete(mesh);
    mesh.layers.set(0);
    const { group, index } = at;
    const last = group.sources.length - 1;
    if (index !== last) {
      // Swap-remove: the last source takes the freed slot.
      const moved = group.sources[last];
      group.sources[index] = moved;
      const tmp = new Matrix4();
      group.mesh.getMatrixAt(last, tmp);
      group.mesh.setMatrixAt(index, tmp);
      this.where.set(moved, { group, index });
    }
    group.sources.pop();
    group.mesh.count = group.sources.length;
    group.mesh.instanceMatrix.needsUpdate = true;
  }

  private grow(group: BatchGroup): void {
    const old = group.mesh;
    const next = this.instanced(group.geometry, group.material, old.instanceMatrix.count * 2, old.renderOrder);
    const tmp = new Matrix4();
    for (let i = 0; i < group.sources.length; i += 1) {
      old.getMatrixAt(i, tmp);
      next.setMatrixAt(i, tmp);
    }
    next.count = group.sources.length;
    old.removeFromParent();
    old.dispose();
    group.mesh = next;
    this.root.add(next);
  }

  private instanced(geometry: BufferGeometry, material: Material, capacity: number, renderOrder: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    mesh.name = `batch:${material.name || material.type}`;
    return mesh;
  }
}

/** The source and its ancestors up to `top` are visible (tier outlines, a sunk taunt shield…). */
function shown(mesh: Object3D, top: Object3D): boolean {
  for (let o: Object3D | null = mesh; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === top) return true;
  }
  return true;
}
