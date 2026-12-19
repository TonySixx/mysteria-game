import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { Mesh } from 'three';
import { unitPosition } from '../../scene/layout/boardLayout';
import { TOKEN } from '../../scene/layout/dimensions';
import {
  createAuraMaterial,
  createDivineShieldMaterial,
  createFrostShellMaterial,
  createSilenceMaterial,
  createStealthMaterial,
  overlayGeometry,
  type OverlayGeometryKind,
  type OverlayMaterial,
} from '../../vfx/runtime/persistent/overlayMaterials';

/** Seconds: grows over [0, GROW], hit at HIT, pops over [POP, POP + POP_LEN], then gone. */
const GROW = 0.8;
const HIT = 1.6;
const POP = 2.8;
const POP_LEN = 0.4;

/** uAmount / uHit of the overlay demo at timeline time `t`. */
function overlayDemoState(t: number): { amount: number; hit: number } {
  const grow = Math.min(1, Math.max(0, t / GROW));
  const amount = t < POP ? grow * grow * (3 - 2 * grow) : t < POP + POP_LEN ? 1 + (t - POP) / POP_LEN : 0;
  const hit = t >= HIT && t < POP ? Math.exp(-(t - HIT) * 6) : 0;
  return { amount, hit };
}

const ROW = [
  { make: () => createDivineShieldMaterial(), geometry: 'shield' as OverlayGeometryKind, lift: 0 },
  { make: () => createFrostShellMaterial(), geometry: 'shell' as OverlayGeometryKind, lift: 0 },
  { make: () => createStealthMaterial(), geometry: 'veil' as OverlayGeometryKind, lift: 0 },
  { make: () => createSilenceMaterial(), geometry: 'seal' as OverlayGeometryKind, lift: TOKEN.height + 0.012 },
  { make: () => createAuraMaterial('#FFD66B', 'up'), geometry: 'aura' as OverlayGeometryKind, lift: 0 },
  { make: () => createAuraMaterial('#B26BFF', 'down'), geometry: 'aura' as OverlayGeometryKind, lift: 0 },
];

/**
 * Gallery view of the persistent overlay materials: shield, frost, stealth, silence on the near
 * row, buff and debuff auras on the far row — each grows, takes a hit and pops on the gallery
 * timeline.
 */
export function OverlayShowcase({ time }: { time: () => number }) {
  const materials = useMemo(() => ROW.map((r) => r.make()), []);
  const meshes = useRef<(Mesh | null)[]>([]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useFrame((state) => {
    const t = time();
    const { amount, hit } = overlayDemoState(t);
    materials.forEach((m: OverlayMaterial, i) => {
      m.uniforms.uAmount.value = amount;
      m.uniforms.uHit.value = hit;
      m.uniforms.uTime.value = state.clock.elapsedTime;
      const mesh = meshes.current[i];
      if (mesh) mesh.visible = amount > 0.001;
    });
  });
  return (
    <>
      {ROW.map((r, i) => {
        // Near row (4 units) first, the rest on the far row.
        const [x, y, z] = i < 4 ? unitPosition('self', i, 4) : unitPosition('opponent', i - 3, 4);
        return (
          <mesh
            key={i}
            ref={(m) => {
              meshes.current[i] = m;
            }}
            geometry={overlayGeometry(r.geometry)}
            material={materials[i]}
            position={[x, y + r.lift, z]}
            renderOrder={40}
          />
        );
      })}
    </>
  );
}
