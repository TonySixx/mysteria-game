import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { Material, Mesh } from 'three';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { createToonMaterial } from '../../materials/toon';
import { crystalMaterial } from '../shared/materials';
import { StatGem } from '../shared/StatGem';
import { usePiece } from './usePiece';

type Vec3 = [number, number, number];

const at = (o: { position: { x: number; y: number; z: number } } | undefined, fallback: Vec3): Vec3 => (o ? [o.position.x, o.position.y, o.position.z] : fallback);

/**
 * The hero medallion model (`pieces.hero`): gilded ring with blade wings, the portrait in its
 * window and the health number on the ruby gem. Lies flat in its own space; HeroMedallion tilts
 * and moves it. Suspends while the GLB loads.
 */
export function HeroMedallionModel({ side, hero, colorBlind, art }: { side: Side; hero: HeroState; colorBlind: boolean; art: Material }) {
  const piece = usePiece('pieces.hero', { side, colorBlind, art, outline: 0.04 });
  return (
    <>
      <primitive object={piece.root} />
      <StatGem kind="health" value={hero.health} radius={0.3} gem={false} gemNode={piece.nodes.hero__gemHealth} position={at(piece.anchors.healthGem, [0, 0.42, 0.8])} />
    </>
  );
}

const SPENT = '#4B4766';

/** The well glows in the crystal's colour (reference: amber behind mine, violet behind theirs). */
const WELLS = {
  self: { M_Enamel: createToonMaterial({ color: '#6B2E0C', emissive: '#C2561A', emissiveIntensity: 0.55, rim: '#FFB35A', rimStrength: 0.5 }) },
  opponent: { M_Enamel: createToonMaterial({ color: '#3A1670', emissive: '#7B3BD6', emissiveIntensity: 0.55, rim: '#C99BFF', rimStrength: 0.5 }) },
} as const;

/**
 * Hero power button model (`pieces.heroPower.self|opponent`): gold bezel, enamel well and the
 * side's crystal (amber mine, violet theirs, as in the reference). The crystal dulls when the
 * power cannot be used; the mana cost stands on the model's cost anchor.
 */
export function HeroPowerModel({ side, cost, live, colorBlind }: { side: Side; cost: number; live: boolean; colorBlind: boolean }) {
  const piece = usePiece(`pieces.heroPower.${side}`, { side, colorBlind, overrides: WELLS[side] });
  const crystal = useRef<Mesh | null>(null);
  const lit = useRef<Material | null>(null);
  const liveRef = useRef(live);
  useEffect(() => {
    liveRef.current = live;
  }, [live]);
  useEffect(() => {
    const node = piece.nodes['hero-power__crystal'] ?? null;
    crystal.current = node;
    lit.current = node ? (node.material as Material) : null;
  }, [piece]);
  useFrame(() => {
    const node = crystal.current;
    if (!node || !lit.current) return;
    const want = liveRef.current ? lit.current : crystalMaterial(SPENT, 0.15);
    if (node.material !== want) node.material = want;
  });
  return (
    <>
      <primitive object={piece.root} />
      <StatGem kind="mana" value={cost} radius={0.15} position={at(piece.anchors.cost, [-0.27, 0.18, -0.27])} />
    </>
  );
}
