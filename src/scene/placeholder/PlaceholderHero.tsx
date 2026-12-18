import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Group, MeshToonMaterial } from 'three';
import { heroRef, sameEntity } from '../../domain/entities';
import type { HeroState } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import { useMatch } from '../../match/react/matchContext';
import { SIDE_COLORS } from '../../vfx/themes';
import { useAnchor } from '../anchors/anchors';
import { heroPosition, heroPowerPosition } from '../layout/boardLayout';
import { HERO } from '../layout/dimensions';
import { createOutlineMaterial, createToonMaterial, toonGradient } from '../materials/toon';
import { GameText } from '../text/GameText';
import { useCardArt } from '../textures/useCardArt';

const R = HERO.diameter / 2;

/** Primitive hero seal + hero power button (WP-BOARD replaces the meshes). */
export function PlaceholderHero({ side, hero, highlighted }: { side: Side; hero: HeroState; highlighted: boolean }) {
  const controller = useMatch();
  const anchor = useAnchor(`hero:${side}`);
  const group = useRef<Group>(null);
  const art = useCardArt(hero.image || null);
  const body = useMemo(() => createToonMaterial({ color: '#4A2F8F', rim: SIDE_COLORS[side], rimStrength: 1 }), [side]);
  const outline = useMemo(() => createOutlineMaterial('#1A1240', 0.06), []);
  const faceRef = useRef<MeshToonMaterial>(null);
  const gem = useMemo(() => createToonMaterial({ color: '#E2324E', emissive: '#E2324E', emissiveIntensity: 0.3 }), []);
  const power = useMemo(() => createToonMaterial({ color: hero.ability.usedThisTurn ? '#5A6192' : '#57D4FF', emissive: '#57D4FF', emissiveIntensity: hero.ability.usedThisTurn ? 0 : 0.35 }), [hero.ability.usedThisTurn]);
  const flash = useRef(0);
  const colors = useMemo(() => ({ white: new Color('#ffffff'), hit: new Color('#ff4060') }), []);

  useEffect(
    () =>
      controller.cues.on('number.float', (p) => {
        if (p.kind === 'damage' && sameEntity(p.target, heroRef(side))) flash.current = 1;
      }),
    [controller, side],
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const dt = controller.clock.delta;
    flash.current = Math.max(0, flash.current - dt * 3);
    g.position.x = Math.sin(flash.current * 50) * 0.08 * flash.current;
    g.position.y = highlighted ? 0.15 : 0;
    faceRef.current?.color.copy(colors.white).lerp(colors.hit, flash.current * 0.7);
  });

  const [x, , z] = heroPosition(side);
  const [px, , pz] = heroPowerPosition(side);
  return (
    <group>
      <group position={[x, 0, z]}>
        <group ref={group}>
          <group ref={anchor}>
            <mesh position-y={HERO.height / 2} material={body}>
              <cylinderGeometry args={[R, R * 1.05, HERO.height, 64]} />
            </mesh>
            <mesh position-y={HERO.height / 2} material={outline} scale={[1.02, 1.05, 1.02]}>
              <cylinderGeometry args={[R, R * 1.05, HERO.height, 64]} />
            </mesh>
            <mesh position-y={HERO.height + 0.002} rotation-x={-Math.PI / 2}>
              <circleGeometry args={[R * 0.86, 64]} />
              <meshToonMaterial key={art?.uuid ?? 'no-art'} ref={faceRef} map={art} gradientMap={toonGradient()} color="#ffffff" />
            </mesh>
            <group position={[R * 0.75, HERO.height + 0.08, R * 0.55]}>
              <mesh material={gem}>
                <sphereGeometry args={[0.36, 16, 12]} />
              </mesh>
              <GameText position-y={0.4} rotation-x={-Math.PI / 2} fontSize={0.5} color={hero.health < hero.maxHealth ? '#FF8A9A' : '#FFFFFF'}>
                {String(hero.health)}
              </GameText>
            </group>
          </group>
        </group>
      </group>
      <group position={[px + 0.6, 0, pz]}>
        <mesh position-y={0.1} material={power}>
          <cylinderGeometry args={[HERO.powerDiameter / 2, HERO.powerDiameter / 2, 0.2, 6]} />
        </mesh>
        <GameText position-y={0.22} rotation-x={-Math.PI / 2} fontSize={0.36} color="#FFFFFF">
          {String(hero.ability.cost)}
        </GameText>
      </group>
    </group>
  );
}
