import { keywordGeometry, keywordMaterial, type KeywordIcon } from './keywordIcons';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { BoxGeometry, LatheGeometry, SphereGeometry, Vector2, type BufferGeometry, type Group, type Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TOKEN } from '../../layout/dimensions';
import { createToonMaterial } from '../../materials/toon';
import { goldMaterial, outlineMaterial } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { createFrostMaterial, createShieldMaterial, type OverlayMaterial } from './overlayMaterials';

const R = TOKEN.diameter / 2;

let tauntGeometry: BufferGeometry | null = null;
let tauntCapGeometry: BufferGeometry | null = null;

function tauntWall(): { wall: BufferGeometry; cap: BufferGeometry } {
  if (!tauntGeometry || !tauntCapGeometry) {
    const base = new LatheGeometry(
      [new Vector2(R * 1.02, 0), new Vector2(R * 1.17, 0), new Vector2(R * 1.17, 0.2), new Vector2(R * 1.02, 0.2), new Vector2(R * 1.02, 0)],
      48,
    );
    const parts: BufferGeometry[] = [base.toNonIndexed()];
    const caps: BufferGeometry[] = [];
    const n = 14;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      const box = new BoxGeometry(0.2, 0.13, 0.15);
      box.rotateY(-a);
      box.translate(Math.cos(a) * R * 1.095, 0.265, Math.sin(a) * R * 1.095);
      parts.push(box.toNonIndexed());
      const cap = new BoxGeometry(0.22, 0.03, 0.17);
      cap.rotateY(-a);
      cap.translate(Math.cos(a) * R * 1.095, 0.34, Math.sin(a) * R * 1.095);
      caps.push(cap.toNonIndexed());
    }
    tauntGeometry = mergeGeometries(parts) ?? base;
    tauntCapGeometry = mergeGeometries(caps) ?? base;
  }
  return { wall: tauntGeometry, cap: tauntCapGeometry };
}

const shieldGeometry = new SphereGeometry(R * 1.16, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);

/** Stone shield-wall ring that rises around a Taunt unit (style bible §1.6 buffs). */
export function TauntWall({ on }: { on: boolean }) {
  const group = useRef<Group>(null);
  const amount = useRef(spring(on ? 1 : 0));
  const onRef = useRef(on);
  const stone = useMemo(() => createToonMaterial({ color: '#8C93BE', emissive: '#1A1240', emissiveIntensity: 0.35, rim: '#E7ECFF', rimStrength: 0.35 }), []);
  const { wall, cap } = tauntWall();
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useEffect(() => () => stone.dispose(), [stone]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const a = stepSpring(amount.current, onRef.current ? 1 : 0, 11, Math.min(dt, 0.1));
    g.visible = a > 0.01;
    g.scale.set(1, Math.max(0.001, a), 1);
    g.position.y = (a - 1) * 0.15;
  });
  return (
    <group ref={group} visible={on}>
      <mesh geometry={wall} material={stone} />
      <mesh geometry={wall} material={outlineMaterial('default', 0.02)} />
      <mesh geometry={cap} material={goldMaterial(null)} />
    </group>
  );
}

/** Golden hex bubble; pops (expands + flashes) when the shield breaks. */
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

const frostGeometry = new SphereGeometry(R * 1.04, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
const shardGeometry = (() => {
  const parts: BufferGeometry[] = [];
  const n = 9;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 + (i % 2) * 0.2;
    const h = 0.32 + ((i * 37) % 5) * 0.06;
    const shard = new BoxGeometry(0.11, h, 0.11);
    shard.translate(0, h / 2, 0);
    shard.rotateZ(((i % 3) - 1) * 0.35);
    shard.rotateX(0.35);
    shard.rotateY(-a + Math.PI / 2);
    shard.translate(Math.cos(a) * R * 0.98, 0, Math.sin(a) * R * 0.98);
    parts.push(shard.toNonIndexed());
  }
  return mergeGeometries(parts) ?? new BoxGeometry();
})();

/** Ice shell grown over a frozen unit, with crystal shards around the rim. */
export function FrostShell({ on }: { on: boolean }) {
  const material = useMemo(() => createFrostMaterial(), []);
  const ice = useMemo(() => createToonMaterial({ color: '#BDF2FF', emissive: '#3FA8D8', emissiveIntensity: 0.5, rim: '#FFFFFF', rimStrength: 0.8 }), []);
  const group = useRef<Group>(null);
  const shell = useRef<Mesh<BufferGeometry, OverlayMaterial>>(null);
  const amount = useRef(spring(on ? 1 : 0));
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  }, [on]);
  useEffect(
    () => () => {
      material.dispose();
      ice.dispose();
    },
    [material, ice],
  );
  useFrame((state, dt) => {
    const g = group.current;
    const s = shell.current;
    if (!g || !s) return;
    const a = stepSpring(amount.current, onRef.current ? 1 : 0, 9, Math.min(dt, 0.1));
    s.material.uniforms.uAmount.value = Math.max(0, Math.min(1, a));
    s.material.uniforms.uTime.value = state.clock.elapsedTime;
    g.visible = a > 0.01;
    g.scale.setScalar(Math.max(0.001, 0.6 + a * 0.4));
  });
  return (
    <group ref={group} visible={on}>
      <mesh ref={shell} geometry={frostGeometry} material={material} scale={[1, 0.42, 1]} renderOrder={41} />
      <mesh geometry={shardGeometry} material={ice} />
    </group>
  );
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
