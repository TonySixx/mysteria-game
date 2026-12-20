import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useEffect, useMemo, useRef } from 'react';
import { Color, CylinderGeometry, Group, Quaternion, Vector3 } from 'three';
import { heroRef, sameEntity } from '../../../domain/entities';
import { refusedOn } from '../boardView';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { anchorPosition, useAnchor } from '../../anchors/anchors';
import { heroPosition, pieceTilt } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';
import type { ArtMaterial } from '../../materials/artMaterial';
import { TargetRing, type TargetMark } from '../aim/TargetRing';
import { DIM_AMOUNT, DIM_DESAT, tintArt } from '../shared/art';
import { useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { HeroMedallionModel } from '../pieces/HeroPieces';
import { flatQuadGeometry } from '../shared/geometry';
import { glowMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';
import { createRuneRingMaterial } from '../tokens/runeRingMaterial';
import { HeroFracture } from './HeroFracture';
import type { HeroDefeat } from './useHeroDefeat';

const R = HERO.diameter / 2;

/** Collider = the medallion face in its tilted frame (review M6); the wings do not pick. */
const proxyGeometry = new CylinderGeometry(R * 1.02, R * 1.02, 0.5, 24);
proxyGeometry.translate(0, 0.2, 0);
const HIT = new Color('#FF3B4E');
const HEAL = new Color('#9DFFBE');
const DIM = new Color('#4A4566');

export interface HeroMedallionProps {
  side: Side;
  broken: boolean;
  effect: HeroDefeat | null;
  hero: HeroState;
  mark: TargetMark;
  /** Teal/plus or red/crosshair target ring (the aim's tone, see `friendlyRing`). */
  friendlyRing: boolean;
  dimmed: boolean;
  hovered: boolean;
  colorBlind: boolean;
}

/**
 * Hero portrait in a large gilded medallion with ornate wings and the ruby health gem at the
 * bottom (reference: top-centre opponent, bottom-centre player). Reacts to hits (flash + shake
 * + knock) and heals; registers the `hero:<side>` anchor and its proxy collider.
 */
export const HeroMedallion = memo(function HeroMedallion({ side, hero, mark, friendlyRing, dimmed, hovered, colorBlind, broken, effect }: HeroMedallionProps) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`hero:${side}`);
  const proxyRef = useProxyRef(registry, { kind: 'hero', side });
  const body = useRef<Group>(null);
  const artRef = useRef<ArtMaterial | null>(null);
  const { angle: tiltAngle, lift: tiltLift } = pieceTilt('hero', side, useLayoutProfile());
  const ring = useMemo(() => createRuneRingMaterial(sideColor(side, colorBlind), side === 'self' ? 0.21 : 0.67), [side, colorBlind]);
  const props = useRef({ dimmed, hovered, mark, tiltAngle, tiltLift });
  const anim = useRef({ flash: 0, flashColor: HIT, shake: 0, knock: spring(0), knockDir: new Vector3(), recoilAt: -1, time: 0, dim: 0, lift: spring(0) });
  const tmp = useMemo(() => ({ q: new Quaternion(), xAxis: new Vector3(1, 0, 0), color: new Color(), v: new Vector3() }), []);

  useEffect(() => {
    props.current = { dimmed, hovered, mark, tiltAngle, tiltLift };
  }, [dimmed, hovered, mark, tiltAngle, tiltLift]);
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
      controller.store.subscribe((next, prev) => {
        if (!refusedOn(next.feedback, prev.feedback, heroRef(side))) return;
        a.shake = 0.8;
        a.flash = 0.5;
        a.flashColor = HIT;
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
    if (broken) {
      // Pivot about the bottom edge as the empty rim falls back onto the stone.
      const age = effect ? (controller.clock.time - effect.impact) * effect.rate : 1;
      const t = effect?.calm ? 1 : Math.min(1, Math.max(0, age / 0.32));
      const tilt = p.tiltAngle * (1 - t * t);
      b.rotation.set(tilt, 0, 0);
      b.position.set(0, R * Math.sin(tilt), 0);
      return;
    }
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
    // Tilt toward the camera about the medallion's base centre (pieceTilt: 6° mine, 26° theirs).
    b.position.y += p.tiltLift;
    b.quaternion.copy(tmp.q.setFromAxisAngle(tmp.xAxis, p.tiltAngle));
    a.flash = Math.max(0, a.flash - real * 2.6);
    a.dim = damp(a.dim, p.dimmed ? 1 : 0, 10, real);
    if (a.flash > 0.01) tintArt(artRef.current, a.flashColor, a.flash * 0.6, a.dim * DIM_DESAT);
    else tintArt(artRef.current, DIM, a.dim * DIM_AMOUNT, a.dim * DIM_DESAT);
    ring.uniforms.uTime.value = state.clock.elapsedTime;
    ring.uniforms.uIntensity.value = damp(ring.uniforms.uIntensity.value, p.dimmed ? 0.35 : 1.15, 8, real);
  });

  const [x, , z] = heroPosition(side);
  const owner = sideColor(side, colorBlind);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(R * 2.9)} material={shadowMaterial()} position-y={0.012} renderOrder={19} />
      {!broken && (
        <>
          <mesh geometry={flatQuadGeometry(R * 2.36)} material={ring} position-y={0.014} renderOrder={20} />
          <mesh geometry={flatQuadGeometry(R * 3.6)} material={glowMaterial(owner, 0.28)} position-y={0.016} renderOrder={21} />
          <TargetRing mark={mark} friendly={friendlyRing} radius={R * 1.32} />
          <group position-y={tiltLift} rotation-x={tiltAngle}>
            <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
          </group>
        </>
      )}
      <group ref={body}>
        <group ref={anchorRef}>
          <Suspense fallback={null}>
            <HeroMedallionModel side={side} hero={hero} artRef={artRef} broken={broken} />
          </Suspense>
        </group>
        {effect && <HeroFracture effect={effect} artRef={artRef} />}
      </group>
    </group>
  );
});
