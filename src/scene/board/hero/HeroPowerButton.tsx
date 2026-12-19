import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Color, CylinderGeometry, Group, Quaternion, RingGeometry, Vector3, type BufferGeometry, type Mesh, type MeshBasicMaterial } from 'three';
import type { HeroState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { useAnchor } from '../../anchors/anchors';
import { heroPowerPosition } from '../../layout/boardLayout';
import { HERO } from '../../layout/dimensions';
import type { ArtMaterial } from '../../materials/artMaterial';
import { useCardArt } from '../../textures/useCardArt';
import { tintArt, useArtMaterial } from '../shared/art';
import { useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { flatQuadGeometry, gemGeometry, sealFrameGeometry, sealHullGeometry } from '../shared/geometry';
import { heroPowerColor, heroPowerKey } from '../shared/heroArt';
import { glowMaterial, goldMaterial, outlineMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { StatGem } from '../shared/StatGem';
import { damp, spring, stepSpring } from '../shared/springs';
import { HERO_TILT } from './HeroMedallion';

const R = HERO.powerDiameter / 2;
const WINDOW = R * 0.74;
const H = 0.24;
const TILT_LIFT = R * Math.sin(HERO_TILT) + 0.01;
const frameGeometry = sealFrameGeometry(WINDOW, R, H, 56);
const hullGeometry = sealHullGeometry(R, H, 48);
const artGeometry = new RingGeometry(0, WINDOW + 0.004, 48, 1);
artGeometry.rotateX(-Math.PI / 2);
const facetGeometry = gemGeometry(8, WINDOW * 0.98, 0.12, Math.PI / 8, 0.5);
const proxyGeometry = new CylinderGeometry(R * 1.1, R * 1.1, 0.7, 16);
proxyGeometry.translate(0, 0.3, 0);
const USED = new Color('#55506E');
const WHITE = new Color('#FFFFFF');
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
export const HeroPowerButton = memo(function HeroPowerButton({ side, hero, usable, active, hovered, colorBlind }: HeroPowerButtonProps) {
  const controller = useMatch();
  const registry = useProxies();
  const anchorRef = useAnchor(`heroPower:${side}`);
  const proxyRef = useProxyRef(registry, { kind: 'heroPower', side });
  const art = useCardArt(heroPowerKey(hero.image), 512);
  const artMaterial = useArtMaterial(art, heroPowerColor(hero.image));
  const body = useRef<Group>(null);
  const glow = useRef<Group>(null);
  const artMesh = useRef<Mesh<BufferGeometry, ArtMaterial | MeshBasicMaterial>>(null);
  const used = hero.ability.usedThisTurn;
  const props = useRef({ usable, active, hovered, used });
  const anim = useRef({ press: spring(0), flip: spring(used ? 1 : 0), flash: 0, lift: spring(0), shine: 0 });
  const tmp = useMemo(() => ({ q: new Quaternion(), tilt: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), HERO_TILT), flip: new Quaternion(), c: new Color() }), []);

  useEffect(() => {
    props.current = { usable, active, hovered, used };
  }, [usable, active, hovered, used]);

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
    b.position.y = TILT_LIFT + lift + press * 0.1;
    // Used this turn: the medallion turns face-down like a spent token (classic card-game read).
    const flip = stepSpring(a.flip, p.used ? 1 : 0, 9, real);
    tmp.flip.setFromAxisAngle(FLIP_AXIS, flip * Math.PI);
    b.quaternion.copy(tmp.tilt).multiply(tmp.flip);
    b.scale.setScalar(1 + press * 0.06);
    a.flash = Math.max(0, a.flash - real * 2.5);
    const icon = artMesh.current;
    if (icon) {
      const live = p.usable || p.active;
      if (a.flash > 0.01) tintArt(icon.material, WHITE, a.flash * 0.7, 0);
      else tintArt(icon.material, USED, live ? 0 : 0.45, live ? 0 : 0.8);
    }
    a.shine = damp(a.shine, p.usable || p.active ? 1 : 0, 6, real);
    if (glow.current) {
      glow.current.visible = a.shine > 0.02;
      glow.current.scale.setScalar(a.shine * (1 + Math.sin(state.clock.elapsedTime * 3) * 0.05 + (p.active ? 0.15 : 0)));
    }
  });

  const [x, , z] = heroPowerPosition(side);
  const color = heroPowerColor(hero.image);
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
          <mesh geometry={frameGeometry} material={goldMaterial(side, colorBlind)} />
          <mesh geometry={hullGeometry} material={outlineMaterial('gold', 0.03)} />
          <mesh ref={artMesh} geometry={artGeometry} material={artMaterial} position-y={H * 0.62} />
          <mesh geometry={facetGeometry} position-y={H * 0.62 + 0.004}>
            <meshBasicMaterial color={color} transparent opacity={0.22} depthWrite={false} toneMapped={false} />
          </mesh>
          <StatGem kind="mana" value={hero.ability.cost} radius={0.17} position={[-R * 0.78, H * 0.8, -R * 0.55]} />
        </group>
      </group>
    </group>
  );
});
