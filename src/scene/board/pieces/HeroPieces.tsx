import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import type { Material, Mesh } from 'three';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useModel } from '../../assets/useModel';
import type { ArtMaterial } from '../../materials/artMaterial';
import { materialForSlot } from '../../materials/slotMaterials';
import { useCardArt } from '../../textures/useCardArt';
import { heroPortraitKey } from '../shared/heroArt';
import { StatGem } from '../shared/StatGem';
import { artOf, useModelArt } from './modelArt';

type Vec3 = [number, number, number];

const at = (o: { position: { x: number; y: number; z: number } } | undefined, fallback: Vec3): Vec3 => (o ? [o.position.x, o.position.y, o.position.z] : fallback);


/** battlefield.png: the hero's health is white on the red gem with a thin dark-red outline. */
const HERO_HEALTH_OUTLINE = { color: '#5A0B18', width: '6%' };
/**
 * The hero medallion model (`pieces.hero`): gilded ring with blade wings, the portrait in its
 * window and the health number on the ruby gem. Lies flat in its own space; HeroMedallion tilts
 * and moves it. Suspends while the GLB loads.
 */
export function HeroMedallionModel({ side, hero, artRef }: { side: Side; hero: HeroState; artRef: RefObject<ArtMaterial | null> }) {
  const model = useModel('pieces.hero', { side, artShape: 'circle' });
  const texture = useCardArt(heroPortraitKey(hero.image), 512);
  useModelArt(model, texture);
  useEffect(() => {
    artRef.current = artOf(model);
    return () => {
      artRef.current = null;
    };
  }, [model, artRef]);
  return (
    <>
      <primitive object={model.scene} />
      <StatGem kind="health" value={hero.health} outline={HERO_HEALTH_OUTLINE} radius={0.24} gem={false} gemNode={model.nodes.hero__gemHealth} position={at(model.anchors.healthGem, [0, 0.42, 0.8])} />
    </>
  );
}

/**
 * Hero power button model (`pieces.heroPower.self|opponent`): gold bezel, enamel well and the
 * side's crystal (amber mine, violet theirs, as in the reference). The crystal goes dull when
 * the power cannot be used (a different shared slot material, never a mutated one); the mana
 * cost stands on the model's cost anchor.
 */
export function HeroPowerModel({ side, cost, live }: { side: Side; cost: number; live: boolean }) {
  const model = useModel(`pieces.heroPower.${side}`, { side });
  const crystal = useRef<Mesh | null>(null);
  const lit = useRef<Material | null>(null);
  const liveRef = useRef(live);
  useEffect(() => {
    liveRef.current = live;
  }, [live]);
  useEffect(() => {
    const node = model.nodes['hero-power__crystal'];
    const mesh = node && (node as Mesh).isMesh ? (node as Mesh) : null;
    crystal.current = mesh;
    lit.current = mesh ? (mesh.material as Material) : null;
  }, [model]);
  useFrame(() => {
    const mesh = crystal.current;
    if (!mesh || !lit.current) return;
    const want = liveRef.current ? lit.current : materialForSlot('M_Rock');
    if (mesh.material !== want) mesh.material = want;
  });
  return (
    <>
      <primitive object={model.scene} />
      <StatGem kind="mana" value={cost} radius={0.15} position={at(model.anchors.cost, [0.27, 0.18, -0.27])} />
    </>
  );
}
