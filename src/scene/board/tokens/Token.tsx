import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, Vector3, type BufferGeometry } from 'three';
import { sameEntity, unitRef } from '../../../domain/entities';
import type { UnitState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { RARITY_COLORS } from '../../../ui/tokens';
import { anchorPosition, useAnchor } from '../../anchors/anchors';
import { TOKEN } from '../../layout/dimensions';
import { useCardArt } from '../../textures/useCardArt';
import type { ArtMaterial } from '../../materials/artMaterial';
import { TargetRing, type TargetMark } from '../aim/TargetRing';
import { useBoardUi, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { tintArt, useArtMaterial } from '../shared/art';
import { flatQuadGeometry, sealFrameGeometry, sealHullGeometry } from '../shared/geometry';
import { crystalMaterial, goldMaterial, outlineMaterial, ringGlowMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { StatGem } from '../shared/StatGem';
import { clamp01, damp, easeInOutCubic, easeOutBack, spring, stepSpring, stepSpring3 } from '../shared/springs';
import { createRuneRingMaterial } from './runeRingMaterial';
import { DivineShield, FrostShell, TauntWall } from './TokenOverlays';
import { RING_FORWARD, TOKEN_FORWARD, TOKEN_LIFT, TOKEN_TILT } from './tokenPose';

const R = TOKEN.diameter / 2;
const WINDOW = R * 0.78;
const FRAME_H = TOKEN.height;
const ART_Y = FRAME_H * 0.62;


const frameGeometry = sealFrameGeometry(WINDOW, R, FRAME_H);
const hullGeometry = sealHullGeometry(R, FRAME_H);
const artGeometry = new RingGeometry(0, WINDOW + 0.004, 64, 1);
artGeometry.rotateX(-Math.PI / 2);
const trimGeometry = new RingGeometry(WINDOW - 0.035, WINDOW + 0.006, 64, 1);
trimGeometry.rotateX(-Math.PI / 2);
const proxyGeometry = new CylinderGeometry(R * 1.05, R * 1.05, 0.7, 16);
proxyGeometry.translate(0, 0.25, 0);

const HIT = new Color('#FF3B4E');
const HEAL = new Color('#9DFFBE');
const DEATH = new Color('#C98CFF');
const DIM = new Color('#4A4566');

interface AttackAnim {
  target: Vector3;
  t: number;
  impactAt: number;
  duration: number;
  rate: number;
  contact: number;
}

export interface TokenProps {
  unit: UnitState;
  side: Side;
  /** Slot position (row re-flow, drag gap). */
  x: number;
  z: number;
  mark: TargetMark;
  dimmed: boolean;
  canAttack: boolean;
  selected: boolean;
  hovered: boolean;
  colorBlind: boolean;
}

/**
 * A unit on the board: round gilded seal with the card art, amber attack and ruby health gems,
 * the owner's rune circle underneath and the keyword overlays. Persistent look comes from the
 * presented snapshot (props); motion comes from cues (summon slam, attack lunge, recoil, damage
 * flash, death crack). Proxy collider and anchor live on the slot so input stays stable.
 */
export const Token = memo(function Token({ unit, side, x, z, mark, dimmed, canAttack, selected, hovered, colorBlind }: TokenProps) {
  const controller = useMatch();
  const ui = useBoardUi();
  const registry = useProxies();
  const id = unit.instanceId;
  const slot = useRef<Group>(null);
  const body = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const halo = useRef<Mesh>(null);
  const artMesh = useRef<Mesh<BufferGeometry, ArtMaterial | MeshBasicMaterial>>(null);
  const shadowMat = useMemo(() => shadowMaterial().clone(), []);
  const anchorRef = useAnchor(`unit:${id}`);
  const proxyRef = useProxyRef(registry, { kind: 'unit', side, id });
  const art = useCardArt(unit.card.image, 512);
  const artMaterial = useArtMaterial(art, '#2A1F5C');
  const ring = useMemo(() => createRuneRingMaterial(sideColor(side, colorBlind), (id.charCodeAt(0) % 17) / 17), [side, colorBlind, id]);
  const trim = crystalMaterial(RARITY_COLORS[unit.card.rarity ?? 'common'], 0.9);
  const props = useRef({ x, z, dimmed, canAttack, selected, hovered, mark });
  const [shieldHitAt, setShieldHitAt] = useState(0);

  const anim = useRef({
    pos: new Vector3(x, 0, z),
    vel: new Vector3(),
    target: new Vector3(),
    lift: spring(0),
    knock: spring(0),
    knockDir: new Vector3(0, 0, 1),
    squash: spring(0),
    spawn: null as null | { t: number; legendary: boolean; rate: number; landed: boolean },
    ignite: 1,
    attack: null as AttackAnim | null,
    recoilAt: -1,
    recoilDir: new Vector3(),
    flash: 0,
    flashColor: HIT,
    shake: 0,
    dying: -1,
    dim: 0,
    time: 0,
  });
  const tmp = useMemo(() => ({ v: new Vector3(), dir: new Vector3(), q: new Quaternion(), tilt: new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), TOKEN_TILT), axis: new Vector3(), color: new Color() }), []);

  useEffect(() => {
    props.current = { x, z, dimmed, canAttack, selected, hovered, mark };
  }, [x, z, dimmed, canAttack, selected, hovered, mark]);

  // Entering with a summon cue: slam down from above (style bible §1.6 summon).
  useEffect(() => {
    const summon = ui.summons.get(id);
    if (!summon) return;
    ui.summons.delete(id);
    const a = anim.current;
    a.spawn = { t: 0, legendary: summon.legendary, rate: summon.rate, landed: false };
    a.ignite = 0;
  }, [ui, id]);

  useEffect(() => () => ring.dispose(), [ring]);
  useEffect(() => () => shadowMat.dispose(), [shadowMat]);

  useEffect(() => {
    const me = unitRef(side, id);
    const a = anim.current;
    const offs = [
      controller.cues.on('unit.attack', (p, meta) => {
        if (sameEntity(p.attacker, me)) {
          const target = new Vector3();
          if (!anchorPosition(p.target, target)) return;
          a.attack = { target, t: 0, impactAt: p.impactAt, duration: p.duration, rate: meta.rate, contact: p.target.kind === 'hero' ? 1.45 : TOKEN.diameter * 0.82 };
        } else if (sameEntity(p.target, me)) {
          const from = new Vector3();
          if (anchorPosition(p.attacker, from)) a.recoilDir.copy(a.pos).sub(from).setY(0).normalize();
          a.recoilAt = a.time + p.impactAt / Math.max(0.01, meta.rate);
        }
      }),
      controller.cues.on('number.float', (p) => {
        if (!sameEntity(p.target, me)) return;
        if (p.kind === 'damage') {
          a.flash = 1;
          a.flashColor = HIT;
          a.shake = 1;
        } else if (p.kind === 'heal') {
          a.flash = 0.8;
          a.flashColor = HEAL;
        }
      }),
      controller.cues.on('unit.shieldPop', (p) => {
        if (sameEntity(p.unit, me)) setShieldHitAt(performance.now());
      }),
      controller.cues.on('fx.effect', (p) => {
        if (p.effectId.startsWith('unit.death') && p.targets.some((t) => sameEntity(t, me))) a.dying = 0;
      }),
      controller.cues.on('board.resync', () => {
        a.attack = null;
        a.spawn = null;
        a.recoilAt = -1;
        a.dying = -1;
        a.ignite = 1;
        a.pos.set(props.current.x, 0, props.current.z);
        a.vel.set(0, 0, 0);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [controller, side, id]);

  useFrame((state) => {
    const s = slot.current;
    const b = body.current;
    if (!s || !b) return;
    const dt = controller.clock.delta;
    const real = controller.clock.realDelta;
    const a = anim.current;
    const p = props.current;
    a.time += dt;

    // Row re-flow / gap: critically damped slide (~0.18 s).
    a.target.set(p.x, 0, p.z);
    stepSpring3(a.pos, a.vel, a.target, 22, dt);
    s.position.copy(a.pos);

    // Body offset (relative to the slot): lift, attack lunge, recoil, spawn, shake.
    const off = tmp.v.set(0, 0, 0);
    let lean = 0;
    let leanAxisFrom: Vector3 | null = null;
    const liftTarget = p.selected ? 0.42 : p.hovered && p.canAttack ? 0.14 : p.mark === 'hot' ? 0.16 : 0;
    off.y += stepSpring(a.lift, liftTarget, 16, real);

    const atk = a.attack;
    if (atk) {
      atk.t += dt * atk.rate;
      const dir = tmp.dir.copy(atk.target).sub(a.pos).setY(0);
      const dist = Math.max(0, dir.length() - atk.contact);
      dir.normalize();
      const wind = atk.impactAt * 0.38;
      let along: number;
      let up: number;
      if (atk.t < wind) {
        const u = easeInOutCubic(atk.t / wind);
        along = -0.32 * u;
        up = 0.32 * u;
        lean = -0.32 * u;
      } else if (atk.t < atk.impactAt) {
        const u = (atk.t - wind) / (atk.impactAt - wind);
        const e = u * u * u;
        along = -0.32 + (dist + 0.32) * e;
        up = 0.32 + Math.sin(u * Math.PI) * 0.45 - 0.32 * u;
        lean = -0.32 + 0.75 * u;
      } else {
        const u = clamp01((atk.t - atk.impactAt) / Math.max(0.01, atk.duration - atk.impactAt));
        const e = easeInOutCubic(u);
        along = dist * (1 - e) - Math.sin(u * Math.PI) * 0.1 * (1 - u);
        up = Math.sin(u * Math.PI) * 0.22;
        lean = 0.43 * (1 - e) - 0.1 * Math.sin(u * Math.PI);
      }
      off.addScaledVector(dir, along);
      off.y += up;
      leanAxisFrom = dir;
      if (atk.t >= atk.duration) a.attack = null;
    }

    if (a.recoilAt >= 0 && a.time >= a.recoilAt) {
      a.recoilAt = -1;
      a.knock.v = 5.2;
      a.knockDir.copy(a.recoilDir);
    }
    const knock = stepSpring(a.knock, 0, 13, dt);
    if (Math.abs(knock) > 1e-4) {
      off.addScaledVector(a.knockDir, knock);
      if (!leanAxisFrom) {
        leanAxisFrom = a.knockDir;
        lean = -knock * 1.2;
      }
    }

    if (a.spawn) {
      const sp = a.spawn;
      sp.t += dt * sp.rate;
      const fall = sp.legendary ? 0.55 : 0.26;
      const startY = sp.legendary ? 3.2 : 1.7;
      const u = clamp01(sp.t / fall);
      off.y += startY * (1 - u * u);
      b.scale.setScalar(0.72 + 0.28 * u);
      if (u >= 1 && !sp.landed) {
        sp.landed = true;
        a.squash.v = sp.legendary ? 7 : 5;
      }
      if (sp.landed && sp.t > fall + 0.6) a.spawn = null;
    } else {
      b.scale.setScalar(1);
    }
    a.ignite = Math.min(1, a.ignite + dt * 2.6);
    const sq = stepSpring(a.squash, 0, 18, dt);
    if (Math.abs(sq) > 1e-4) b.scale.set(b.scale.x * (1 + sq * 0.09), b.scale.y * (1 - sq * 0.16), b.scale.z * (1 + sq * 0.09));

    if (a.shake > 0) {
      a.shake = Math.max(0, a.shake - real * 3.5);
      off.x += Math.sin(state.clock.elapsedTime * 70) * 0.06 * a.shake;
    }
    if (a.dying >= 0) {
      a.dying += dt;
      const k = clamp01(a.dying / 0.3);
      off.x += Math.sin(state.clock.elapsedTime * 90) * 0.04 * k;
      off.y += 0.08 * k;
    }
    b.position.copy(off);
    b.position.y += TOKEN_LIFT;
    b.position.z += TOKEN_FORWARD;

    // Lean toward the movement (attack) on top of the camera tilt.
    if (leanAxisFrom && Math.abs(lean) > 1e-4) {
      tmp.axis.set(leanAxisFrom.z, 0, -leanAxisFrom.x).normalize();
      tmp.q.setFromAxisAngle(tmp.axis, -lean);
      b.quaternion.copy(tmp.q).multiply(tmp.tilt);
    } else {
      b.quaternion.copy(tmp.tilt);
    }

    // Ground pieces follow the body over the board.
    if (shadow.current) {
      shadow.current.position.set(off.x, 0.012, off.z + TOKEN_FORWARD);
      const h = Math.max(0, off.y);
      shadow.current.scale.setScalar(1 + h * 0.45);
      // Blob shadow (review R3): spreads and fades as the piece lifts — the depth cue while dragging/attacking.
      (shadow.current.material as MeshBasicMaterial).opacity = 0.55 * (1 - clamp01(h / 1.6) * 0.65);
    }
    if (halo.current) {
      const show = p.canAttack || p.selected;
      halo.current.visible = show;
      if (show) halo.current.scale.setScalar(1 + Math.sin(state.clock.elapsedTime * 3.2) * 0.04 + (p.selected ? 0.12 : 0));
    }

    // Art tint: damage/heal flash, death glow, dim when not a valid target.
    a.flash = Math.max(0, a.flash - real * 3.2);
    a.dim = damp(a.dim, p.dimmed ? 1 : 0, 10, real);
    const art = artMesh.current;
    if (art) {
      if (a.dying >= 0) tintArt(art.material, DEATH, clamp01(a.dying / 0.3) * 0.8, 0.3);
      else if (a.flash > 0.01) tintArt(art.material, a.flashColor, a.flash * 0.65, a.dim * 0.5);
      else tintArt(art.material, DIM, a.dim * 0.55, a.dim * 0.6);
    }

    // Rune ring.
    const u = ring.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uIgnite.value = Math.max(0.001, easeOutBack(a.ignite, 1.4) * (a.dying >= 0 ? 1 - clamp01(a.dying / 0.3) * 0.6 : 1));
    const intensity = p.dimmed ? 0.35 : p.selected ? 1.9 : p.canAttack ? 1.35 + Math.sin(state.clock.elapsedTime * 3.2) * 0.2 : 1;
    u.uIntensity.value = damp(u.uIntensity.value, intensity * (a.ignite < 1 ? 1 + (1 - a.ignite) * 2 : 1), 10, real);
  });

  const atkTone = unit.baseAttack !== undefined && unit.attack > unit.baseAttack ? 'buffed' : 'normal';
  const hpTone = unit.health < unit.maxHealth ? 'damaged' : unit.card.health !== undefined && unit.maxHealth > unit.card.health ? 'buffed' : 'normal';
  const owner = sideColor(side, colorBlind);
  return (
    <group ref={slot} position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(TOKEN.ringDiameter)} material={ring} position={[0, 0.014, RING_FORWARD]} renderOrder={20} />
      <mesh ref={halo} geometry={flatQuadGeometry(TOKEN.ringDiameter * 1.25)} material={ringGlowMaterial(owner, 0.9)} position={[0, 0.02, RING_FORWARD]} renderOrder={22} visible={false} />
      <mesh ref={shadow} geometry={flatQuadGeometry(R * 2.5)} material={shadowMat} position-y={0.012} renderOrder={19} />
      <group position-z={RING_FORWARD}>
        <TargetRing mark={mark} friendly={side === 'self'} radius={R * 1.45} />
      </group>
      <mesh ref={proxyRef} geometry={proxyGeometry} position-z={TOKEN_FORWARD} visible={false} />
      <group ref={body}>
        <group ref={anchorRef}>
          <mesh geometry={frameGeometry} material={goldMaterial(side, colorBlind)} />
          <mesh geometry={hullGeometry} material={outlineMaterial('gold', 0.032)} />
          <mesh ref={artMesh} geometry={artGeometry} material={artMaterial} position-y={ART_Y} />
          <mesh geometry={trimGeometry} material={trim} position-y={ART_Y + 0.004} />
          <StatGem kind="attack" value={unit.attack} tone={atkTone} radius={0.25} position={[-R * 0.66, FRAME_H * 0.78, R * 0.6]} />
          <StatGem kind="health" value={unit.health} tone={hpTone} radius={0.25} position={[R * 0.66, FRAME_H * 0.78, R * 0.6]} />
          <TauntWall on={unit.taunt} />
          <FrostShell on={unit.frozen} />
          <DivineShield on={unit.divineShield} hitAt={shieldHitAt} />
        </group>
      </group>
    </group>
  );
});
