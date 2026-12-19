import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { SphereGeometry, type BufferGeometry, type Group, type Mesh } from 'three';
import { useModel } from '../../assets/useModel';
import { TOKEN } from '../../layout/dimensions';
import { damp, spring, stepSpring } from '../shared/springs';
import { keywordGeometry, keywordMaterial, type KeywordIcon } from './keywordIcons';
import { createShieldMaterial, type OverlayMaterial } from './overlayMaterials';

const R = TOKEN.diameter / 2;

const shieldGeometry = new SphereGeometry(R * 1.16, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);

/**
 * Golden hex bubble. Its break is the VFX runtime's (`fx.effect keyword.divineShield.pop` from
 * the director): when the keyword goes, the bubble only vanishes quickly under that burst.
 */
export function DivineShield({ on }: { on: boolean }) {
  const material = useMemo(() => createShieldMaterial(), []);
  const mesh = useRef<Mesh<BufferGeometry, OverlayMaterial>>(null);
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((state, dt) => {
    const m = mesh.current;
    if (!m) return;
    const u = m.material.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uHit.value = damp(u.uHit.value, 0, 6, dt);
    // Rises in softly, disappears fast (the VFX pop covers the break).
    u.uAmount.value = damp(u.uAmount.value, onRef.current ? 1 : 0, onRef.current ? 8 : 30, dt);
    m.scale.setScalar(0.9 + u.uAmount.value * 0.1);
    m.visible = u.uAmount.value > 0.01;
  });
  return <mesh ref={mesh} geometry={shieldGeometry} material={material} position-y={-0.02} scale={[1, 0.72, 1]} renderOrder={40} visible={on} />;
}

/** Ice shell (`pieces.frozenShell`) grown over a frozen unit; the VFX plays the freeze burst. */
export function FrostShell({ on }: { on: boolean }) {
  const group = useRef<Group>(null);
  const amount = useRef(spring(on ? 1 : 0));
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const a = stepSpring(amount.current, onRef.current ? 1 : 0, 9, Math.min(dt, 0.1));
    g.visible = a > 0.01;
    g.scale.set(Math.max(0.001, 0.7 + a * 0.3), Math.max(0.001, a), Math.max(0.001, 0.7 + a * 0.3));
  });
  return (
    <group ref={group} visible={on}>
      <Suspense fallback={null}>
        <FrostShellModel />
      </Suspense>
    </group>
  );
}

function FrostShellModel() {
  const model = useModel('pieces.frozenShell');
  return <primitive object={model.scene} />;
}

/** Badge places on the seal's far rim (token space), clear of the rarity stone at 12 o'clock. */
const BADGE_SLOTS = [150, 30, 124, 56].map((deg) => {
  const a = (deg * Math.PI) / 180;
  return [Math.cos(a) * 0.74, 0.27, -Math.sin(a) * 0.74] as [number, number, number];
});

/** Keyword state badges (review M4): see keywordIcons. Lies on the seal, tilts with it. */
export function KeywordBadges({ icons }: { icons: readonly KeywordIcon[] }) {
  const material = keywordMaterial();
  return (
    <>
      {icons.slice(0, BADGE_SLOTS.length).map((icon, i) => (
        <mesh key={icon} geometry={keywordGeometry(icon)} material={material} position={BADGE_SLOTS[i]} scale={0.32} renderOrder={41} />
      ))}
    </>
  );
}
