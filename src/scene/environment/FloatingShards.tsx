import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { Object3D, type BufferGeometry, type InstancedMesh, type Material, type Mesh } from 'three';
import { BOARD_MODELS } from '../assets/sets/board';
import { useModel } from '../assets/useModel';
import { CRYSTAL_VARIANTS, ROCK_VARIANTS, shardPlacements, type ShardPlacement } from './environmentLayout';

interface Batch {
  key: string;
  geometry: BufferGeometry;
  material: Material;
  items: ShardPlacement[];
}

const dummy = new Object3D();

function writeMatrices(mesh: InstancedMesh, items: ShardPlacement[], t: number) {
  items.forEach((p, i) => {
    dummy.position.set(p.position[0], p.position[1] + Math.sin(t * p.bobSpeed + p.phase) * p.bob, p.position[2]);
    dummy.rotation.set(p.rotation[0] + Math.sin(t * 0.21 + p.phase) * 0.05, p.rotation[1] + t * p.spin, p.rotation[2]);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
}

/**
 * Rocks and crystals floating in the void around the platform (board.shards variants,
 * instanced, with the variants' shared slot materials: M_Rock with COLOR_0, M_Crystal_*). Slow bob and spin when `animate`; frozen in place otherwise (low tier, reduced
 * motion).
 */
export function FloatingShards({ count, animate }: { count: number; animate: boolean }) {
  const model = useModel(BOARD_MODELS.shards, { outlines: false });
  const batches = useMemo<Batch[]>(() => {
    const placements = shardPlacements(count);
    const out: Batch[] = [];
    const add = (kind: 'rock' | 'crystal', variants: number) => {
      for (let v = 0; v < variants; v++) {
        const node = model.nodes[`board-shards__${kind}${v}`] as Mesh | undefined;
        const items = placements.filter((p) => p.kind === kind && p.variant === v);
        if (!node?.isMesh || items.length === 0) continue;
        out.push({ key: `${kind}${v}`, geometry: node.geometry, material: node.material as Material, items });
      }
    };
    add('rock', ROCK_VARIANTS);
    add('crystal', CRYSTAL_VARIANTS);
    return out;
  }, [model, count]);

  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const t = useRef(0);
  useLayoutEffect(() => {
    batches.forEach((b, i) => {
      const m = meshes.current[i];
      if (m) writeMatrices(m, b.items, 0);
    });
  }, [batches]);
  useFrame((_, dt) => {
    if (!animate) return;
    t.current += dt;
    batches.forEach((b, i) => {
      const m = meshes.current[i];
      if (m) writeMatrices(m, b.items, t.current);
    });
  });

  return (
    <>
      {batches.map((b, i) => (
        <instancedMesh
          key={b.key}
          ref={(m) => {
            meshes.current[i] = m;
          }}
          args={[b.geometry, b.material, b.items.length]}
          frustumCulled={false}
        />
      ))}
    </>
  );
}
