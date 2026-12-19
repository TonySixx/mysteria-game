import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useEffect, useMemo, useRef } from 'react';
import { Color, CylinderGeometry, Group, Quaternion, Vector3 } from 'three';
import { heroRef, sameEntity } from '../../../domain/entities';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { anchorPosition, useAnchor } from '../../anchors/anchors';
import { heroPosition } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';
import { useCardArt } from '../../textures/useCardArt';
import { TargetRing, type TargetMark } from '../aim/TargetRing';
import { tintArt, useArtMaterial } from '../shared/art';
import { useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { HeroMedallionModel } from '../pieces/HeroPieces';
import { flatQuadGeometry } from '../shared/geometry';
import { heroPortraitKey } from '../shared/heroArt';
import { glowMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { createRuneRingMaterial } from '../tokens/runeRingMaterial';
import { PIECE_TILT } from '../tokens/tokenPose';

const R = HERO.diameter / 2;
/** Medallions share the token tilt (tokens/tokenPose.ts). */
export const HERO_TILT = PIECE_TILT;
const TILT_LIFT = R * Math.sin(HERO_TILT) + 0.01;

const proxyGeometry = new CylinderGeometry(R * 1.02, R * 1.02, 0.9, 20);
proxyGeometry.translate(0, 0.35, 0);
const HIT = new Color('#FF3B4E');
const HEAL = new Color('#9DFFBE');
const DIM = new Color('#4A4566');

export interface HeroMedallionProps {
  side: Side;
  hero: HeroState;
  mark: TargetMark;
  dimmed: boolean;
  hovered: boolean;
  colorBlind: boolean;
}

/**
 * Hero portrait in a large gilded medallion with ornate wings and the ruby health gem at the
 * bottom (reference: top-centre opponent, bottom-centre player). Reacts to hits (flash + shake
 * + knock) and heals; registers the `hero:<side>` anchor and its proxy collider.
 */
export const HeroMedallion = memo(function HeroMedallion({ side, hero, mark, dimmed, hovered, colorBlind }: HeroMedallionProps) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`hero:${side}`);
  const proxyRef = useProxyRef(registry, { kind: 'hero', side });
  const body = useRef<Group>(null);
  const art = useCardArt(heroPortraitKey(hero.image), 512);
  const artMaterial = useArtMaterial(art, '#2A1F5C');
  const ring = useMemo(() => createRuneRingMaterial(sideColor(side, colorBlind), side === 'self' ? 0.21 : 0.67), [side, colorBlind]);
  const props = useRef({ dimmed, hovered, mark });
  const anim = useRef({ flash: 0, flashColor: HIT, shake: 0, knock: spring(0), knockDir: new Vector3(), recoilAt: -1, time: 0, dim: 0, lift: spring(0) });
  const tmp = useMemo(() => ({ q: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), HERO_TILT), color: new Color(), v: new Vector3() }), []);

  useEffect(() => {
    props.current = { dimmed, hovered, mark };
  }, [dimmed, hovered, mark]);
  useEffect(() => () => ring.dispose(), [ring]);

  useEffect(() => {
    const me = heroRef(side);
    const a = anim.current;
    const offs = [
      controller.cues.on('number.float', (p) => {
        if (!sameEntity(p.target, me)) return;
        if (p.kind === 'damage') {
          a.flash = 1;
          a.flashColor = HIT;
          a.shake = Math.min(1.4, 0.6 + Math.abs(p.value) * 0.12);
        } else if (p.kind === 'heal') {
          a.flash = 0.9;
          a.flashColor = HEAL;
        }
      }),
      controller.cues.on('unit.attack', (p, meta) => {
        if (!sameEntity(p.target, me)) return;
        const from = new Vector3();
        const [hx, , hz] = heroPosition(side);
        if (anchorPosition(p.attacker, from)) a.knockDir.set(hx - from.x, 0, hz - from.z).normalize();
        a.recoilAt = a.time + p.impactAt / Math.max(0.01, meta.rate);
      }),
      controller.cues.on('board.resync', () => {
        a.recoilAt = -1;
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [controller, side]);

  useFrame((state) => {
    const b = body.current;
    if (!b) return;
    const dt = controller.clock.delta;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    a.time += dt;
    if (a.recoilAt >= 0 && a.time >= a.recoilAt) {
      a.recoilAt = -1;
      a.knock.v = 3.4;
    }
    const knock = stepSpring(a.knock, 0, 12, dt);
    const off = tmp.v.copy(a.knockDir).multiplyScalar(knock);
    off.y = stepSpring(a.lift, p.hovered || p.mark === 'hot' ? 0.12 : 0, 14, real);
    if (a.shake > 0) {
      a.shake = Math.max(0, a.shake - real * 2.6);
      off.x += Math.sin(state.clock.elapsedTime * 62) * 0.07 * a.shake;
    }
    b.position.copy(off);
    b.position.y += TILT_LIFT;
    b.quaternion.copy(tmp.q);
    a.flash = Math.max(0, a.flash - real * 2.6);
    a.dim = damp(a.dim, p.dimmed ? 1 : 0, 10, real);
    if (a.flash > 0.01) tintArt(artMaterial, a.flashColor, a.flash * 0.6, a.dim * 0.5);
    else tintArt(artMaterial, DIM, a.dim * 0.5, a.dim * 0.6);
    ring.uniforms.uTime.value = state.clock.elapsedTime;
    ring.uniforms.uIntensity.value = damp(ring.uniforms.uIntensity.value, p.dimmed ? 0.35 : 1.15, 8, real);
  });

  const [x, , z] = heroPosition(side);
  const owner = sideColor(side, colorBlind);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(R * 3.1)} material={ring} position-y={0.014} renderOrder={20} />
      <mesh geometry={flatQuadGeometry(R * 3.6)} material={glowMaterial(owner, 0.28)} position-y={0.016} renderOrder={21} />
      <mesh geometry={flatQuadGeometry(R * 2.9)} material={shadowMaterial()} position-y={0.012} renderOrder={19} />
      <TargetRing mark={mark} friendly={side === 'self'} radius={R * 1.32} />
      <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
      <group ref={body}>
        <group ref={anchorRef}>
          <Suspense fallback={null}>
            <HeroMedallionModel side={side} hero={hero} colorBlind={colorBlind} art={artMaterial} />
          </Suspense>
        </group>
      </group>
    </group>
  );
});
