import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { PlaneGeometry, type Group, type ShaderMaterial } from 'three';
import { BackdropCard } from '../shared/BackdropCard';
import type { BackdropUniforms } from '../shared/backdropMaterials';
import { setPosition, setRotation } from '../shared/backdropRuntime';
import { CARD_GLOW } from '../shared/cardLook';
import { glowMaterial } from '../shared/glow';
import type { FloatingCardSpec } from './menuSceneSpec';

const DEG = Math.PI / 180;
const BACK_GLOW = '#5FD8FF';

interface CardProps {
  spec: FloatingCardSpec;
  uniforms: BackdropUniforms;
  glow: PlaneGeometry;
  glowMaterial: ShaderMaterial;
  motion: number;
}

function FloatingCard({ spec, uniforms, glow, glowMaterial: glowMat, motion }: CardProps) {
  const group = useRef<Group>(null);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const t = uniforms.uTime.value * motion;
    const w = (2 * Math.PI) / spec.period;
    setPosition(g, spec.position[0], spec.position[1] + Math.sin(t * w + spec.phase) * spec.bob, spec.position[2]);
    setRotation(
      g,
      (spec.pitch + Math.sin(t * w * 0.7 + spec.phase) * 2) * DEG,
      (spec.yaw + Math.sin(t * w * 0.5 + spec.phase + 1) * 4) * DEG,
      (spec.roll + Math.sin(t * w * 0.6 + spec.phase + 2) * 1.5) * DEG,
      'YXZ',
    );
  });
  return (
    <group ref={group} position={spec.position as [number, number, number]} scale={spec.scale}>
      <mesh geometry={glow} material={glowMat} renderOrder={5} />
      {spec.face ? (
        <BackdropCard face={spec.face} uniforms={uniforms} />
      ) : (
        <group rotation={[0, Math.PI, 0]}>
          <BackdropCard face={{ rarity: 'common', type: 'unit', art: null }} uniforms={uniforms} />
        </group>
      )}
    </group>
  );
}

/**
 * Cards floating around the crystal (menu.png): the shared 3D card (`pieces.card.*`,
 * WP-ASSET-PIECES) with its art, name and stats, or turned to show its back.
 */
export function FloatingCards({ cards, uniforms, motion }: { cards: readonly FloatingCardSpec[]; uniforms: BackdropUniforms; motion: number }) {
  const glow = useMemo(() => {
    const g = new PlaneGeometry(1.5 * 1.7, 2.1 * 1.5);
    g.translate(0, 0, -0.1);
    return g;
  }, []);
  const materials = useMemo(() => cards.map((c) => glowMaterial(c.face ? CARD_GLOW[c.face.rarity] : BACK_GLOW, 0.2, uniforms, 0.25, 4)), [cards, uniforms]);
  useEffect(
    () => () => {
      materials.forEach((m) => m.dispose());
      glow.dispose();
    },
    [materials, glow],
  );
  return (
    <group>
      {cards.map((spec, i) => (
        <FloatingCard key={i} spec={spec} uniforms={uniforms} glow={glow} glowMaterial={materials[i]} motion={motion} />
      ))}
    </group>
  );
}
