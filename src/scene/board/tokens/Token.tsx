import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useEffect, useMemo, useRef } from 'react';
import { Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { sameEntity, unitRef } from '../../../domain/entities';
import { refusedOn } from '../boardView';
import type { UnitState } from '../../../domain/snapshot';
import type { Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { anchorPosition, useAnchor } from '../../anchors/anchors';
import { pieceTilt } from '../../layout/boardLayout';
import { TOKEN } from '../../layout/dimensions';
import type { ArtMaterial } from '../../materials/artMaterial';
import { TargetRing, type TargetMark } from '../aim/TargetRing';
import { BatchOwnerContext } from '../batch/useBatched';
import { useBoardUi, useLayoutProfile, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { DIM_AMOUNT, DIM_DESAT, tintArt } from '../shared/art';
import { idPhase } from '../shared/hash';
import { TokenSeal } from '../pieces/TokenSeal';
import { flatQuadGeometry } from '../shared/geometry';
import { ringGlowMaterial, shadowMaterial, sideColor } from '../shared/materials';
import { clamp01, damp, easeInOutCubic, easeOutBack, spring, stepSpring, stepSpring3 } from '../shared/springs';
import { createRuneRingMaterial } from './runeRingMaterial';
import { keywordIcons } from './keywordIcons';
import { DivineShield, FrostShell, KeywordBadges } from './TokenOverlays';

const R = TOKEN.diameter / 2;
/** Collider = the seal's face, in the tilted frame (review M6): a flat disc a hair wider than the bezel. */
const proxyGeometry = new CylinderGeometry(R * 1.03, R * 1.03, 0.4, 24);
proxyGeometry.translate(0, 0.15, 0);

const HIT = new Color('#FF3B4E');
const HEAL = new Color('#9DFFBE');
const DEATH = new Color('#C98CFF');
const DIM = new Color('#4A4566');

interface AttackAnim {
  /** Null while holding a wind-up whose target is not known yet (lean toward the enemy row). */
  target: Vector3 | null;
  t: number;
  /** End of the wind-up (tilt back), then the lunge to contact at `impactAt`. */
  windup: number;
  impactAt: number;
  duration: number;
  rate: number;
  contact: number;
  /** `unit.attackWindup`: stop at the end of the wind-up until `unit.attack` (resume) or `unit.attackCancel`. */
  hold: boolean;
}

/** Rune ring under a token: ~1.3× the seal like the reference, its glyph band clear of the seal's front rim. */
export const RUNE_RING_DIAMETER = TOKEN.diameter * 1.3;

/** Settling back from an interrupted attack (`unit.attackCancel`), seconds. */
export const ATTACK_SETTLE_S = 0.28;

export interface TokenProps {
  unit: UnitState;
  side: Side;
  /** Slot position (row re-flow, drag gap). */
  x: number;
  z: number;
  /** Row scale (`rowScale`): the whole piece (seal, ring, gems, text, overlays, hit shape) eases to it. */
  scale: number;
  mark: TargetMark;
  /** Teal/plus or red/crosshair target ring (the aim's tone, see `friendlyRing`). */
  friendlyRing: boolean;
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
export const Token = memo(function Token({ unit, side, x, z, scale, mark, friendlyRing, dimmed, canAttack, selected, hovered, colorBlind }: TokenProps) {
  const controller = useMatch();
  const ui = useBoardUi();
  const batchOwner = useMemo(() => ui.batcher.owner(), [ui]);
  const registry = useProxies();
  const id = unit.instanceId;
  const self = useMemo(() => unitRef(side, id), [side, id]);
  const slot = useRef<Group>(null);
  const body = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const halo = useRef<Mesh>(null);
  const shadowMat = useMemo(() => shadowMaterial().clone(), []);
  const anchorRef = useAnchor(`unit:${id}`);
  const proxyRef = useProxyRef(registry, { kind: 'unit', side, id });
  const artRef = useRef<ArtMaterial | null>(null);
  const { angle: tiltAngle, lift: tiltLift } = pieceTilt('token', side, useLayoutProfile());
  const ring = useMemo(() => createRuneRingMaterial(sideColor(side, colorBlind), idPhase(id)), [side, colorBlind, id]);
  const props = useRef({ x, z, scale, dimmed, canAttack, selected, hovered, mark, tiltAngle, tiltLift });

  const anim = useRef({
    pos: new Vector3(x, 0, z),
    scale,
    vel: new Vector3(),
    target: new Vector3(),
    lift: spring(0),
    knock: spring(0),
    knockDir: new Vector3(0, 0, 1),
    squash: spring(0),
    spawn: null as null | { t: number; legendary: boolean; rate: number; landed: boolean },
    ignite: 1,
    attack: null as AttackAnim | null,
    /** Pose the token had when an attack was cancelled; eases back to rest over ATTACK_SETTLE_S. */
    settle: null as null | { t: number; off: Vector3; lean: number; dir: Vector3 },
    lastOff: new Vector3(),
    lastLean: 0,
    lastDir: new Vector3(0, 0, -1),
    recoilAt: -1,
    recoilDir: new Vector3(),
    flash: 0,
    flashColor: HIT,
    shake: 0,
    dying: -1,
    dim: 0,
    time: 0,
  });
  const tmp = useMemo(() => ({ v: new Vector3(), dir: new Vector3(), q: new Quaternion(), tilt: new Quaternion(), xAxis: new Vector3(1, 0, 0), axis: new Vector3(), color: new Color() }), []);

  useEffect(() => {
    props.current = { x, z, scale, dimmed, canAttack, selected, hovered, mark, tiltAngle, tiltLift };
  }, [x, z, scale, dimmed, canAttack, selected, hovered, mark, tiltAngle, tiltLift]);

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
          const windup = Math.min(p.windup > 0 ? p.windup : p.impactAt * 0.38, p.impactAt * 0.9);
          // A resumed attack starts from the held wind-up pose.
          const t = p.resume && a.attack?.hold ? windup : 0;
          a.attack = { target, t, windup, impactAt: p.impactAt, duration: p.duration, rate: meta.rate, contact: p.target.kind === 'hero' ? 1.45 : TOKEN.diameter * 0.82, hold: false };
          a.settle = null;
        } else if (sameEntity(p.target, me)) {
          const from = new Vector3();
          if (anchorPosition(p.attacker, from)) a.recoilDir.copy(a.pos).sub(from).setY(0).normalize();
          a.recoilAt = a.time + p.impactAt / Math.max(0.01, meta.rate);
        }
      }),
      controller.cues.on('unit.attackWindup', (p, meta) => {
        if (!sameEntity(p.attacker, me)) return;
        const target = new Vector3();
        const known = p.target !== null && anchorPosition(p.target, target);
        a.attack = { target: known ? target : null, t: 0, windup: Math.max(0.05, p.windup), impactAt: 1, duration: 1, rate: meta.rate, contact: TOKEN.diameter * 0.82, hold: true };
        a.settle = null;
      }),
      controller.cues.on('unit.attackCancel', (p) => {
        if (p.attacker !== null && !sameEntity(p.attacker, me)) return;
        if (!a.attack) return;
        a.attack = null;
        a.settle = { t: 0, off: a.lastOff.clone(), lean: a.lastLean, dir: a.lastDir.clone() };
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
      controller.cues.on('fx.effect', (p) => {
        if (p.effectId.startsWith('unit.death') && p.targets.some((t) => sameEntity(t, me))) a.dying = 0;
      }),
      // Refused on this unit (blocked / invalid target): a short "no" shake with a red flash.
      controller.store.subscribe((next, prev) => {
        if (!refusedOn(next.feedback, prev.feedback, me)) return;
        a.shake = 0.8;
        a.flash = 0.55;
        a.flashColor = HIT;
      }),
      controller.cues.on('board.resync', () => {
        a.attack = null;
        a.settle = null;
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

    // Row re-flow / gap: critically damped slide (~0.18 s); the row scale eases along.
    a.target.set(p.x, 0, p.z);
    stepSpring3(a.pos, a.vel, a.target, 22, dt);
    s.position.copy(a.pos);
    a.scale = damp(a.scale, p.scale, 9, real);
    s.scale.setScalar(a.scale);
    // Offsets below are world distances (lunge to contact, shake); the slot group is scaled.
    const inv = 1 / a.scale;

    // Body offset (relative to the slot): lift, attack lunge, recoil, spawn, shake.
    const off = tmp.v.set(0, 0, 0);
    let lean = 0;
    let leanAxisFrom: Vector3 | null = null;
    const liftTarget = p.selected ? 0.42 : p.hovered && p.canAttack ? 0.14 : p.mark === 'hot' ? 0.16 : 0;
    off.y += stepSpring(a.lift, liftTarget, 16, real);

    const atk = a.attack;
    if (atk) {
      atk.t += dt * atk.rate;
      if (atk.hold) atk.t = Math.min(atk.t, atk.windup);
      const dir = atk.target ? tmp.dir.copy(atk.target).sub(a.pos).setY(0) : tmp.dir.set(0, 0, side === 'self' ? -1 : 1);
      const dist = Math.max(0, dir.length() - atk.contact);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, side === 'self' ? -1 : 1);
      dir.normalize();
      const wind = atk.windup;
      let along: number;
      let up: number;
      if (atk.hold || atk.t < wind) {
        const u = easeInOutCubic(Math.min(1, atk.t / wind));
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
      a.lastOff.set(dir.x * along, up, dir.z * along);
      a.lastLean = lean;
      a.lastDir.copy(dir);
      if (!atk.hold && atk.t >= atk.duration) a.attack = null;
    } else if (a.settle) {
      // Interrupted attack: ease the held pose back to rest.
      const st = a.settle;
      st.t += dt;
      const k = 1 - easeInOutCubic(clamp01(st.t / ATTACK_SETTLE_S));
      off.addScaledVector(st.off, k);
      lean = st.lean * k;
      leanAxisFrom = tmp.dir.copy(st.dir);
      if (st.t >= ATTACK_SETTLE_S) a.settle = null;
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
    b.position.copy(off).multiplyScalar(inv);
    // Tilt toward the camera about the seal's base centre (WP-RENDER measurement, pieceTilt).
    b.position.y += p.tiltLift;
    tmp.tilt.setFromAxisAngle(tmp.xAxis, p.tiltAngle);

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
      shadow.current.position.set(off.x * inv, 0.012, off.z * inv);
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
    const artMaterial = artRef.current;
    if (a.dying >= 0) tintArt(artMaterial, DEATH, clamp01(a.dying / 0.3) * 0.8, 0.3);
    else if (a.flash > 0.01) tintArt(artMaterial, a.flashColor, a.flash * 0.65, a.dim * DIM_DESAT);
    else tintArt(artMaterial, DIM, a.dim * DIM_AMOUNT, a.dim * DIM_DESAT);

    // Rune ring.
    const u = ring.uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uIgnite.value = Math.max(0.001, easeOutBack(a.ignite, 1.4) * (a.dying >= 0 ? 1 - clamp01(a.dying / 0.3) * 0.6 : 1));
    const intensity = p.dimmed ? 0.35 : p.selected ? 1.9 : p.canAttack ? 1.08 + Math.sin(state.clock.elapsedTime * 3.2) * 0.12 : 1;
    u.uIntensity.value = damp(u.uIntensity.value, intensity * (a.ignite < 1 ? 1 + (1 - a.ignite) * 2 : 1), 10, real);

    // The seal's shared parts are drawn instanced: hand them this frame's pose.
    ui.batcher.write(batchOwner, s);
  });

  const baseAttack = unit.baseAttack ?? unit.card.attack;
  const atkTone = baseAttack === undefined || unit.attack === baseAttack ? 'normal' : unit.attack > baseAttack ? 'buffed' : 'damaged';
  const icons = useMemo(() => keywordIcons(unit), [unit]);
  const hpTone = unit.health < unit.maxHealth ? 'damaged' : unit.card.health !== undefined && unit.maxHealth > unit.card.health ? 'buffed' : 'normal';
  const owner = sideColor(side, colorBlind);
  return (
    <group ref={slot} position={[x, 0, z]}>
      <mesh geometry={flatQuadGeometry(RUNE_RING_DIAMETER)} material={ring} position-y={0.014} renderOrder={20} />
      <mesh ref={halo} geometry={flatQuadGeometry(RUNE_RING_DIAMETER * 1.08)} material={ringGlowMaterial(owner, 0.32)} position-y={0.02} renderOrder={22} visible={false} />
      <mesh ref={shadow} geometry={flatQuadGeometry(R * 2.5)} material={shadowMat} position-y={0.012} renderOrder={19} />
      <TargetRing mark={mark} friendly={friendlyRing} radius={R * 1.45} />
      {/* Tilted like the resting seal, but not with its motion: input stays put while it lunges. */}
      <group position-y={tiltLift} rotation-x={tiltAngle}>
        <mesh ref={proxyRef} geometry={proxyGeometry} visible={false} />
      </group>
      <group ref={body}>
        <group ref={anchorRef}>
          <Suspense fallback={null}>
            <BatchOwnerContext.Provider value={batchOwner}>
              <TokenSeal unit={unit} side={side} artRef={artRef} attackTone={atkTone} healthTone={hpTone} />
            </BatchOwnerContext.Provider>
          </Suspense>
          <FrostShell on={unit.frozen} unit={self} />
          <DivineShield on={unit.divineShield} unit={self} />
          <KeywordBadges icons={icons} />
        </group>
      </group>
    </group>
  );
});
