import { useMemo } from 'react';
import { BOARD, HERO, TOKEN } from '../layout/dimensions';
import { slotX } from '../layout/boardLayout';
import { createToonMaterial } from '../materials/toon';

/** Primitive stand-in for the battlefield environment (WP-ASSET-BATTLEFIELD replaces it). */
export function PlaceholderTable() {
  const stone = useMemo(() => createToonMaterial({ color: '#24184F' }), []);
  const rim = useMemo(() => createToonMaterial({ color: '#4A2F8F' }), []);
  const rune = useMemo(() => createToonMaterial({ color: '#2EE6D6', emissive: '#2EE6D6', emissiveIntensity: 0.6 }), []);
  const runeFoe = useMemo(() => createToonMaterial({ color: '#E83FCB', emissive: '#E83FCB', emissiveIntensity: 0.6 }), []);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02} material={stone}>
        <planeGeometry args={[BOARD.halfWidth * 2 + 4, BOARD.halfDepth * 2 + 2.5]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01} material={rim}>
        <ringGeometry args={[HERO.z + 1.6, HERO.z + 1.9, 64]} />
      </mesh>
      {[1, -1].map((sign) =>
        Array.from({ length: BOARD.maxUnits }, (_, i) => (
          <mesh key={`${sign}:${i}`} rotation-x={-Math.PI / 2} position={[slotX(i, BOARD.maxUnits), 0, BOARD.rowZ * sign]} material={sign > 0 ? rune : runeFoe}>
            <ringGeometry args={[TOKEN.diameter / 2 + 0.04, TOKEN.diameter / 2 + 0.09, 48]} />
          </mesh>
        )),
      )}
      <mesh rotation-x={-Math.PI / 2} position-y={0} material={rim}>
        <planeGeometry args={[BOARD.halfWidth * 2, 0.05]} />
      </mesh>
    </group>
  );
}
