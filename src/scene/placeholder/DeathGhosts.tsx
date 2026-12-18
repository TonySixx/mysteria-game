import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Group, Vector3 } from 'three';
import { entityKey } from '../../domain/entities';
import { useMatch } from '../../match/react/matchContext';
import { anchorPosition } from '../anchors/anchors';
import { TOKEN } from '../layout/dimensions';
import { createToonMaterial } from '../materials/toon';

interface Ghost {
  key: string;
  position: Vector3;
}

const CHUNKS = 10;

/**
 * Dying units: the presented snapshot already removed them (commit before cue), so the death
 * plays on a ghost at the anchor's last-known position. WP-VFX-CONTENT replaces the cubes with
 * the pre-fractured token shatter.
 */
export function DeathGhosts() {
  const controller = useMatch();
  const [ghosts, setGhosts] = useState<Ghost[]>([]);

  useEffect(() => {
    const add = (ref: Parameters<typeof entityKey>[0]) => {
      const position = new Vector3();
      if (!anchorPosition(ref, position)) return;
      setGhosts((g) => [...g, { key: `${entityKey(ref)}:${performance.now()}`, position }]);
    };
    const offDie = controller.cues.on('unit.die', (p) => add(p.unit));
    const offRemove = controller.cues.on('unit.remove', (p) => add(p.unit));
    return () => {
      offDie();
      offRemove();
    };
  }, [controller]);

  return (
    <>
      {ghosts.map((g) => (
        <Shatter key={g.key} position={g.position} onDone={() => setGhosts((all) => all.filter((x) => x.key !== g.key))} />
      ))}
    </>
  );
}

function Shatter({ position, onDone }: { position: Vector3; onDone: () => void }) {
  const controller = useMatch();
  const group = useRef<Group>(null);
  const t = useRef(0);
  const done = useRef(false);
  const material = useMemo(() => createToonMaterial({ color: '#5A6192', emissive: '#A64DFF', emissiveIntensity: 0.4 }), []);
  const chunks = useMemo(
    () =>
      Array.from({ length: CHUNKS }, (_, i) => {
        const angle = (i / CHUNKS) * Math.PI * 2 + (i % 3) * 0.3;
        return { dir: new Vector3(Math.cos(angle), 0.9 + (i % 4) * 0.35, Math.sin(angle)), spin: 4 + (i % 5) };
      }),
    [],
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    t.current += controller.clock.delta;
    const k = t.current;
    g.children.forEach((child, i) => {
      const c = chunks[i];
      child.position.set(c.dir.x * k * 2.2, Math.max(0, c.dir.y * k * 3 - 6 * k * k), c.dir.z * k * 2.2);
      child.rotation.set(k * c.spin, k * c.spin * 0.7, 0);
      child.scale.setScalar(Math.max(0.001, 1 - k / 1.1));
    });
    if (k > 1.1 && !done.current) {
      done.current = true;
      onDone();
    }
  });

  return (
    <group ref={group} position={position}>
      {chunks.map((_, i) => (
        <mesh key={i} material={material}>
          <boxGeometry args={[TOKEN.diameter * 0.22, TOKEN.height, TOKEN.diameter * 0.22]} />
        </mesh>
      ))}
    </group>
  );
}
