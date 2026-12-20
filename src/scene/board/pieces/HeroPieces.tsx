import { useEffect, useLayoutEffect, type RefObject } from 'react';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { heroPowerAssetName } from '../../../lib/cardAssets';
import { useModel } from '../../assets/useModel';
import { setArtTexture, type ArtMaterial } from '../../materials/artMaterial';
import { useCardArt } from '../../textures/useCardArt';
import { flatQuadGeometry } from '../shared/geometry';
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
export function HeroMedallionModel({ side, hero, artRef, broken }: { side: Side; hero: HeroState; artRef: RefObject<ArtMaterial | null>; broken: boolean }) {
  const model = useModel('pieces.hero', { side: broken ? null : side, artShape: 'circle' });
  const texture = useCardArt(heroPortraitKey(hero.image), 512);
  useModelArt(model, texture);
  useLayoutEffect(() => {
    if (!broken) return;
    // Keep the frame, its outline and all anchors. Restore the private instance on replay.
    const parts = model.scene.children.filter(node => /^hero__(art|wings|gemHealth)/.test(node.name));
    model.scene.remove(...parts);
    return () => { model.scene.add(...parts); };
  }, [model, broken]);
  useEffect(() => {
    artRef.current = artOf(model);
    return () => {
      artRef.current = null;
    };
  }, [model, artRef]);
  return (
    <>
      <primitive object={model.scene} />
      {!broken && <StatGem kind="health" value={hero.health} outline={HERO_HEALTH_OUTLINE} radius={0.24} gem={false} gemNode={model.nodes.hero__gemHealth} position={at(model.anchors.healthGem, [0, 0.42, 0.8])} />}
    </>
  );
}

/** Same icon as the hero selector, inset just below the gold lip of the GLB. */
export function HeroPowerModel({ side, hero, icon }: { side: Side; hero: HeroState; icon: ArtMaterial }) {
  const model = useModel(`pieces.heroPower.${side}`, { side });
  const texture = useCardArt(heroPowerAssetName(hero.image), 512);
  useLayoutEffect(() => {
    model.nodes['hero-power__crystal']?.removeFromParent();
    setArtTexture(icon, texture);
  }, [model, icon, texture]);
  return (
    <>
      <primitive object={model.scene} />
      <mesh geometry={flatQuadGeometry(0.6)} material={icon} position-y={0.186} />
      <StatGem kind={hero.ability.usedThisTurn ? 'manaDim' : 'mana'} value={hero.ability.cost} radius={0.15} position={at(model.anchors.cost, [0.27, 0.18, -0.27])} />
    </>
  );
}
