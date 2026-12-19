import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useEffect, useMemo, useRef } from 'react';
import { CylinderGeometry, Group, Quaternion, Vector3 } from 'three';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { heroPowerPosition, pieceTilt } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';
import { useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { HeroPowerModel } from '../pieces/HeroPieces';
import { flatQuadGeometry } from '../shared/geometry';
import { glowMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { damp, spring, stepSpring } from '../shared/springs';

const R = HERO.powerDiameter / 2;
const proxyGeometry = new CylinderGeometry(R * 1.1, R * 1.1, 0.7, 16);
proxyGeometry.translate(0, 0.3, 0);
const FLIP_AXIS = new Vector3(0, 0, 1);

export interface HeroPowerButtonProps {
  side: Side;
  hero: HeroState;
  /** Clickable now (my turn, enough mana, not used, nothing pending) — fix B4. */
  usable: boolean;
  /** Being aimed (targeted power armed). */
  active: boolean;
  hovered: boolean;
  colorBlind: boolean;
}

/**
 * Hero power: the power's icon under a faceted crystal in a round gold bezel next to the hero,
 * with its mana cost gem. Glows in the owner colour when usable, greys out when used or not
 * affordable (PARITY 61, 62 / B4); presses in with a flash when the power fires (`hero.ability`).
 */
/** The button rests on the hero's blade wing (reference), not under it. */
const WING_CLEARANCE = 0.18;

export const HeroPowerButton = memo(function HeroPowerButton({ side, hero, usable, active, hovered, colorBlind }: HeroPowerButtonProps) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`heroPower:${side}`);
  const proxyRef = useProxyRef(registry, { kind: 'heroPower', side });
  const body = useRef<Group>(null);
  const glow = useRef<Group>(null);
  const used = hero.ability.usedThisTurn;
  // The button leans with its hero medallion (same tilt), sized to its own radius.
  const { angle: tiltAngle } = pieceTilt('hero', side, useLayoutProfile());
  const props = useRef({ usable, active, hovered, used, tiltAngle });
  const anim = useRef({ press: spring(0), flip: spring(used ? 1 : 0), flash: 0, lift: spring(0), shine: 0 });
  const tmp = useMemo(() => ({ q: new Quaternion(), tilt: new Quaternion(), xAxis: new Vector3(1, 0, 0), flip: new Quaternion() }), []);

  useEffect(() => {
    props.current = { usable, active, hovered, used, tiltAngle };
  }, [usable, active, hovered, used, tiltAngle]);

  useEffect(
    () =>
      controller.cues.on('hero.ability', (p) => {
        if (p.side !== side) return;
        anim.current.press.v = -2.2;
        anim.current.flash = 1;
      }),
    [controller, side],
  );

  useFrame((state) => {
    const b = body.current;
    if (!b) return;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    const press = stepSpring(a.press, 0, 16, real);
    const lift = stepSpring(a.lift, p.active ? 0.3 : p.hovered && p.usable ? 0.14 : 0, 14, real);
    b.position.y = R * Math.sin(p.tiltAngle) + WING_CLEARANCE + lift + press * 0.1;
    // Used this turn: the medallion turns face-down like a spent token (classic card-game read).
    const flip = stepSpring(a.flip, p.used ? 1 : 0, 9, real);
    tmp.flip.setFromAxisAngle(FLIP_AXIS, flip * Math.PI);
    b.quaternion.copy(tmp.tilt.setFromAxisAngle(tmp.xAxis, p.tiltAngle)).multiply(tmp.flip);
    b.scale.setScalar(1 + press * 0.06);
    a.flash = Math.max(0, a.flash - real * 2.5);
    a.shine = damp(a.shine, p.usable || p.active ? 1 : 0, 6, real);
    if (glow.current) {
      glow.current.visible = a.shine > 0.02;
      glow.current.scale.setScalar(a.shine * (1 + Math.sin(state.clock.elapsedTime * 3) * 0.05 + (p.active ? 0.15 : 0)));
    }
  });

  const [x, , z] = heroPowerPosition(side);
  const owner = sideColor(side, colorBlind);
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(R * 2.6)} material={shadowMaterial()} position-y={0.01} renderOrder={19} />
      <group ref={glow}>
        <mesh geometry={flatQuadGeometry(R * 3.6)} material={glowMaterial(owner, 0.6)} position-y={0.02} renderOrder={22} />
      </group>
      <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
      <group ref={body}>
        <group ref={anchorRef}>
          <Suspense fallback={null}>
            <HeroPowerModel side={side} cost={hero.ability.cost} live={usable || active} />
          </Suspense>
        </group>
      </group>
    </group>
  );
});
