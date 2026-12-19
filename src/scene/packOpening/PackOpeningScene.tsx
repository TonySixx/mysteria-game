import { Billboard } from '@react-three/drei';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Color, Vector3, type Group, type Mesh } from 'three';
import { useQuality } from '../../quality/qualityStore';
import { BackdropCard, type BackdropCardFace } from '../backdrops/shared/BackdropCard';
import type { BackdropUniforms } from '../backdrops/shared/backdropMaterials';
import { glowMaterial } from '../backdrops/shared/glow';
import { CARD_GLOW } from '../backdrops/shared/cardLook';
import { PackModel } from '../backdrops/pack/PackModel';
import { BACK_DROP, PACK_SCALE, SLOT_SCALE } from '../backdrops/pack/packSpec';
import { PackStage, type StageAnchors } from '../backdrops/pack/PackStage';
import { RevealFx } from '../backdrops/pack/RevealFx';
import { GameText } from '../text/GameText';
import { allEventKeys, dueEvents, emptyLog, scriptedLog, stagePose, stampFlips, type ChoreoLog, type PoseInput, type StagePose } from './choreography';
import { pinnedSceneTime } from './clock';
import { FAN, fanPosition, pillarMaterial, placeAt, poseCard, setCursor, slotRoll, setPush, setSparkles, setStrength, setVisible, sparkleGeometry, sparkleMaterial, yawOf } from './stageRuntime';
import type { PackOpeningSceneProps, SceneCard } from './types';

/** The drag across the seal that opens the pack (share of the canvas width). */
const TEAR_DRAG = 0.24;
const BACK_FACE: BackdropCardFace = { rarity: 'common', type: 'unit', art: null };
const PILLAR = { rare: '#3D8BFF', epic: '#A64DFF', legendary: '#FFC93C' } as const;
const q = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 20) / 20;

interface Clock {
  /** Scene seconds (animation speed applied). */
  now: () => number;
  /** Pose of this frame (cached per clock value). */
  pose: () => StagePose;
}

/**
 * The 3D pack opening (pack-opening.png) on the WP-ASSET-MENU-PACK stage: sealed tome → tear →
 * burst → three cards fly out face down → flips with rarity light → card-back drop → summary.
 * Animation only; the screen's state machine decides, this scene reports milestones and cues.
 */
export default function PackOpeningScene(props: PackOpeningSceneProps) {
  const [anchors, setAnchors] = useState<StageAnchors | null>(null);
  const push = useMemo(() => ({ current: 0 }), []);
  const focus = useMemo(() => ({ current: 0 }), []);
  const { onReady } = props;
  return (
    <PackStage onAnchors={setAnchors} onReady={onReady} push={push} focus={focus} still={pinnedSceneTime() ?? undefined}>
      {(uniforms) => anchors && <Choreography {...props} anchors={anchors} uniforms={uniforms} push={push} cameraFocus={focus} />}
    </PackStage>
  );
}

interface ChoreographyProps extends PackOpeningSceneProps {
  anchors: StageAnchors;
  uniforms: BackdropUniforms;
  push: { current: number };
  /** PackStage `focus` (camera close on the sealed tome). */
  cameraFocus: { current: number };
}

function Choreography(props: ChoreographyProps) {
  const { anchors, uniforms, push, cameraFocus, variant, cards, cardBackSlug, drop, phase, tear, revealed, skipped, focus, reducedMotion, speed, onTear, onOpen, onFlip, onCue, onMilestone } = props;
  const tier = useQuality((s) => s.settings);
  const n = cards.length;
  const rarities = useMemo(() => cards.map((c) => c.rarity), [cards]);

  // --- clock and log -------------------------------------------------------------------------
  const clock = useRef(0);
  const log = useRef<ChoreoLog>(emptyLog(n));
  const fired = useRef(new Set<string>());
  const inputRef = useRef<PoseInput>({ rarities, hasBack: drop !== null, reduced: reducedMotion, tear });
  const cache = useRef<{ t: number; pose: StagePose | null }>({ t: -1, pose: null });
  const callbacks = useRef({ onCue, onMilestone });
  useEffect(() => {
    inputRef.current = { rarities, hasBack: drop !== null, reduced: reducedMotion, tear };
    callbacks.current = { onCue, onMilestone };
  });

  const api = useMemo<Clock>(
    () => ({
      now: () => pinnedSceneTime() ?? clock.current,
      pose: () => {
        const t = pinnedSceneTime() ?? clock.current;
        if (cache.current.pose && cache.current.t === t) return cache.current.pose;
        const pose = stagePose(log.current, t, inputRef.current);
        cache.current = { t, pose };
        return pose;
      },
    }),
    [],
  );

  // First sight of the state: a pinned clock gets a deterministic log; a skipped / restored
  // opening starts in its end pose; anything else starts sealed.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // a restored summary (refresh, crash) shows the end pose instead of replaying the opening
    const atEnd = skipped || (phase === 'summary' && pinnedSceneTime() === null);
    if (pinnedSceneTime() !== null || atEnd) {
      log.current = scriptedLog(phase, revealed, reducedMotion, atEnd);
      if (atEnd) allEventKeys(n).forEach((k) => fired.current.add(k));
    }
  }, [phase, revealed, reducedMotion, skipped, n]);

  // Stamp what the machine asks for on the scene clock.
  useEffect(() => {
    const now = api.now();
    let next = log.current;
    if (skipped && !next.skipped) {
      next = { ...next, skipped: true };
      allEventKeys(n).forEach((k) => fired.current.add(k));
    }
    if (!next.skipped) {
      if (next.openAt === null && phase !== 'sealed' && phase !== 'tearing') next = { ...next, openAt: now };
      next = stampFlips(next, revealed, now, reducedMotion);
      if (phase === 'backDrop' && next.backAt === null) next = { ...next, backAt: now };
      if (phase === 'summary' && next.backAt !== null && next.backDoneAt === null) next = { ...next, backDoneAt: now };
    }
    if (next !== log.current) {
      log.current = next;
      cache.current.pose = null;
    }
  }, [api, phase, revealed, skipped, reducedMotion, n]);

  // RevealFx strengths are props: quantised so React re-renders only on visible steps.
  const [fx, setFx] = useState({ burst: 0, tome: 0, ribbons: 0, s1: 0, s2: 0 });
  const pushRef = push;
  const size = useThree((s) => s.size);
  useFrame((_, delta) => {
    clock.current += Math.min(delta, 0.1) * Math.max(0.5, speed);
    const t = api.now();
    const due = dueEvents(log.current, t, inputRef.current, fired.current);
    for (const e of due) {
      fired.current.add(e.key);
      if (e.cue) callbacks.current.onCue(e.cue);
      if (e.milestone) callbacks.current.onMilestone(e.milestone);
    }
    const pose = api.pose();
    setPush(pushRef, pose.push);
    // phones: the camera sits close on the sealed tome (the full shot leaves it small and low)
    setPush(cameraFocus, Math.min(size.width, size.height) <= 600 ? pose.focus : 0);
    const next = { burst: q(pose.cards[0]?.light ?? 0), tome: q(pose.tome), ribbons: q(pose.ribbons), s1: q((pose.cards[1]?.light ?? 0) * 1.1), s2: q((pose.cards[2]?.light ?? 0) * 1.1) };
    if (next.burst !== fx.burst || next.tome !== fx.tome || next.ribbons !== fx.ribbons || next.s1 !== fx.s1 || next.s2 !== fx.s2) setFx(next);
  });

  // --- the tome: tap or drag across the seal --------------------------------------------------
  const gl = useThree((s) => s.gl);
  const dragging = useRef(false);
  const sealed = phase === 'sealed' || phase === 'tearing';
  const onTomeDown = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      if (!sealed || dragging.current) return;
      e.stopPropagation();
      dragging.current = true;
      callbacks.current.onCue('pack.pickup');
      const startX = e.nativeEvent.clientX;
      const width = Math.max(1, gl.domElement.clientWidth);
      let amount = 0;
      let charged = false;
      const move = (ev: PointerEvent) => {
        amount = Math.min(1, Math.abs(ev.clientX - startX) / (width * TEAR_DRAG));
        if (amount >= 0.3 && !charged) {
          charged = true;
          callbacks.current.onCue('pack.charge');
        }
        onTear(amount);
        if (amount >= 1) finish();
      };
      const finish = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', cancel);
        if (!dragging.current) return;
        dragging.current = false;
        // a tap (no real drag) or a drag past 60 % opens; a short drag snaps back
        if (amount < 0.05 || amount >= 0.6) onOpen();
        else onTear(0);
      };
      const cancel = () => {
        amount = 0.3;
        finish();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', cancel);
    },
    [sealed, gl, onTear, onOpen],
  );

  const [hover, setHover] = useState<number | null>(null);
  const hot = focus ?? hover;
  const flippable = phase === 'opening' || phase === 'revealing';
  useEffect(() => {
    const el = gl.domElement;
    setCursor(el, (hover !== null && flippable && !revealed[hover]) || (hover === -1 && sealed) ? 'pointer' : '');
    return () => setCursor(el, '');
  }, [gl, hover, flippable, revealed, sealed]);

  const pack = anchors.pack;
  const emit = anchors.cardEmit;
  // the stage's slot anchors, laid out as the fan of pack-opening.png
  const slots = useMemo(() => {
    const cx = anchors.slots[0]?.position.x ?? 0;
    return anchors.slots.map((s, i) => ({ position: fanPosition(s.position, cx, i), quaternion: s.quaternion }));
  }, [anchors]);
  const centre = slots[0]?.position;
  const sides = useMemo(() => slots.slice(1, 3).map((s) => s.position), [slots]);
  const poseAt = useCallback(() => api.pose().pack, [api]);
  if (!pack || !emit || !centre) return null;

  return (
    <>
      <group position={pack.position} quaternion={pack.quaternion} scale={PACK_SCALE}>
        <PackModel variant={variant} uniforms={uniforms} poseAt={poseAt} />
      </group>
      {/* hit box of the sealed tome (drag across it or tap it) */}
      {sealed && (
        <mesh
          position={[pack.position.x, pack.position.y + 0.15, pack.position.z]}
          onPointerDown={onTomeDown}
          onPointerOver={() => setHover(-1)}
          onPointerOut={() => setHover(null)}
        >
          <boxGeometry args={[3.0, 2.0, 2.2]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {cards.map((card, i) => (
        <StageCard
          key={i}
          index={i}
          card={card}
          slot={slots[i]}
          centreX={centre.x}
          emit={emit}
          api={api}
          uniforms={uniforms}
          cardBackSlug={cardBackSlug}
          hot={hot === i}
          reduced={reducedMotion}
          artSize={tier.artSize}
          sparkles={tier.ambientFx}
          onClick={flippable && !revealed[i] ? () => onFlip(i) : undefined}
          onHover={(on) => setHover((h) => (on ? i : h === i ? null : h))}
        />
      ))}
      {[3, 4].map((slot, k) =>
        slots[slot] ? (
          <DecorBack key={slot} k={k} slot={slots[slot]} centreX={centre.x} emit={emit} api={api} cardBackSlug={cardBackSlug} reduced={reducedMotion} yieldToDrop={slot === 3 && drop !== null} />
        ) : null,
      )}
      {drop && slots[3] && <DropCard slug={drop.slug} slot={slots[3]} centreX={centre.x} emit={emit} show={anchors.backDrop ?? new Vector3(...BACK_DROP.position)} api={api} uniforms={uniforms} reduced={reducedMotion} sparkles={tier.ambientFx} />}
      <RevealFx
        uniforms={uniforms}
        motion={reducedMotion ? 0 : 1}
        pack={pack.position}
        centre={centre}
        sides={sides}
        burst={fx.burst}
        burstRarity={rarities[0]}
        tome={fx.tome}
        ribbons={fx.ribbons}
        swirls={[fx.s1, fx.s2]}
      />
    </>
  );
}

interface StageCardProps {
  index: number;
  card: SceneCard;
  slot: StageAnchors['slots'][number] | undefined;
  centreX: number;
  emit: Vector3;
  api: Clock;
  uniforms: BackdropUniforms;
  cardBackSlug: string;
  hot: boolean;
  reduced: boolean;
  artSize: 512 | 1024;
  sparkles: boolean;
  onClick?: () => void;
  onHover: (on: boolean) => void;
}

/** One card: flight, flip, its rarity light (halo, pillar, sparkles) and the NEW / ×n badge. */
function StageCard({ index, card, slot, centreX, emit, api, uniforms, cardBackSlug, hot, reduced, artSize, sparkles, onClick, onHover }: StageCardProps) {
  const group = useRef<Group>(null);
  const halo = useRef<Mesh>(null);
  const pillar = useRef<Mesh>(null);
  const badge = useRef<Group>(null);
  const lights = useRef<Group>(null);
  const hotLevel = useRef(0);
  const face = useMemo<BackdropCardFace>(
    () => ({ rarity: card.rarity, type: card.type, art: card.art, name: card.name, mana: card.manaCost, attack: card.attack ?? undefined, health: card.health ?? undefined }),
    [card],
  );
  const glowBase = useMemo(() => new Color(CARD_GLOW[card.rarity]), [card.rarity]);
  const pillarColor = card.rarity === 'rare' || card.rarity === 'epic' || card.rarity === 'legendary' ? PILLAR[card.rarity] : null;
  const pillarBase = useMemo(() => (pillarColor ? new Color(pillarColor) : null), [pillarColor]);
  const mats = useMemo(
    () => ({
      halo: glowMaterial(CARD_GLOW[card.rarity], 1, uniforms, 0.08, 2.5),
      pillar: pillarColor ? pillarMaterial(pillarColor, uniforms) : null,
      sparkle: sparkleMaterial(card.rarity === 'legendary' ? '#FFE9A8' : '#D9B8FF', uniforms),
    }),
    [card.rarity, pillarColor, uniforms],
  );
  const sparkleGeo = useMemo(() => sparkleGeometry(card.rarity === 'legendary' ? 90 : 50), [card.rarity]);
  useEffect(
    () => () => {
      mats.halo.dispose();
      mats.pillar?.dispose();
      mats.sparkle.dispose();
      sparkleGeo.dispose();
    },
    [mats, sparkleGeo],
  );
  const withSparkles = sparkles && !reduced && (card.rarity === 'epic' || card.rarity === 'legendary');
  const yaw = slot ? yawOf(slot.quaternion) : 0;
  const roll = slot ? slotRoll(slot.position.x, centreX, index) : 0;

  useFrame(() => {
    const g = group.current;
    if (!g || !slot) return;
    const pose = api.pose().cards[index];
    if (!pose) return;
    g.visible = pose.shown;
    const t = api.now();
    const target = hot && !pose.faceUp && pose.travel >= 1 ? 1 : 0;
    hotLevel.current += (target - hotLevel.current) * 0.18;
    // a slow hover once in the slot, each card on its own phase
    const bob = reduced || pose.travel < 1 ? 0 : Math.sin(t * 0.9 + index * 2.1) * 0.07;
    poseCard(g, emit, slot.position, {
      travel: pose.travel,
      arc: pose.arc,
      lift: pose.lift + hotLevel.current * 0.25,
      bob,
      scale: SLOT_SCALE[index] * FAN.size[index] * pose.scale * (1 + hotLevel.current * 0.04),
      yaw,
      roll,
      flip: pose.flip,
      tremble: pose.tremble,
      time: t,
      squash: reduced,
    });
    const p = slot.position;
    // light: a faint rarity leak around the back (pack-opening.png), the anticipation glow, the reveal peak
    const leak = pose.travel >= 1 && !pose.faceUp ? 0.22 + hotLevel.current * 0.3 : 0;
    const light = Math.max(pose.light, leak * (card.rarity === 'common' || card.rarity === 'uncommon' ? 0.6 : 1));
    setVisible(lights.current, pose.shown && light > 0.01);
    if (halo.current) {
      setStrength(mats.halo, glowBase, 0.9 * light);
      const size = SLOT_SCALE[index] * FAN.size[index] * (2.2 + 1.4 * light + pose.anticipation);
      placeAt(halo.current, 0, 0, 0, size, size * 1.2);
    }
    if (pillar.current && mats.pillar && pillarBase) {
      const strength = pose.faceUp || pose.anticipation > 0 ? light : 0;
      setStrength(mats.pillar, pillarBase, 1.4 * strength);
      setVisible(pillar.current, strength > 0.01);
    }
    if (lights.current) lights.current.position.set(p.x, p.y, p.z - 0.6);
    setSparkles(mats.sparkle, withSparkles ? Math.min(1, light * 1.3) : 0);
    setVisible(badge.current, pose.faceUp && pose.sinceFace > 0.3);
  });

  if (!slot) return null;
  return (
    <>
      <group ref={lights} visible={false}>
        <Billboard>
          <mesh ref={halo} material={mats.halo} renderOrder={3}>
            <planeGeometry />
          </mesh>
        </Billboard>
        {mats.pillar && (
          <mesh ref={pillar} material={mats.pillar} position={[0, 6.5, -0.3]} scale={[SLOT_SCALE[index] * 1.5, 16, 1]} renderOrder={2} visible={false}>
            <planeGeometry />
          </mesh>
        )}
        {withSparkles && <points geometry={sparkleGeo} material={mats.sparkle} frustumCulled={false} renderOrder={9} scale={SLOT_SCALE[index]} position={[0, 0, 0.8]} />}
      </group>
      <group
        ref={group}
        visible={false}
        onClick={
          onClick
            ? (e) => {
                e.stopPropagation();
                onClick();
              }
            : undefined
        }
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(true);
        }}
        onPointerOut={() => onHover(false)}
      >
        <BackdropCard face={face} cardBack={cardBackSlug} backSize={1024} artSize={artSize} />
        <group ref={badge} visible={false} position={[0, -1.4, 0.06]}>
          <ComicLabel text={card.isNew ? 'NEW' : `×${card.owned}`} gold={card.isNew} />
        </group>
      </group>
    </>
  );
}

interface DropCardProps {
  slug: string;
  slot: StageAnchors['slots'][number];
  centreX: number;
  emit: Vector3;
  show: Vector3;
  api: Clock;
  uniforms: BackdropUniforms;
  reduced: boolean;
  sparkles: boolean;
}

/** A dropped card back: rises to the front, turning, under an amethyst pillar; then rests at slot 3. */
function DropCard({ slug, slot, centreX, emit, show, api, uniforms, reduced, sparkles }: DropCardProps) {
  const group = useRef<Group>(null);
  const lights = useRef<Group>(null);
  const halo = useRef<Mesh>(null);
  const mats = useMemo(() => ({ halo: glowMaterial('#C08BFF', 1, uniforms, 0.1, 2), pillar: pillarMaterial(PILLAR.epic, uniforms), sparkle: sparkleMaterial('#E6CCFF', uniforms) }), [uniforms]);
  const geo = useMemo(() => sparkleGeometry(60), []);
  const haloBase = useMemo(() => new Color('#C08BFF'), []);
  const pillarBase = useMemo(() => new Color(PILLAR.epic), []);
  useEffect(
    () => () => {
      Object.values(mats).forEach((m) => m.dispose());
      geo.dispose();
    },
    [mats, geo],
  );
  const slotYaw = yawOf(slot.quaternion);
  const slotLean = slotRoll(slot.position.x, centreX, 3);
  const mid = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const b = api.pose().back;
    g.visible = b.shown;
    setVisible(lights.current, b.shown && b.light > 0.01);
    if (!b.shown) return;
    const t = api.now();
    mid.lerpVectors(emit, show, b.rise).lerp(slot.position, b.settle);
    const scale = (reduced ? 1 : 0.4 + 0.6 * b.rise) * (BACK_DROP.scale + (SLOT_SCALE[3] - BACK_DROP.scale) * b.settle);
    const spin = reduced ? 0 : (1 - b.rise) * Math.PI * 2;
    // the back faces the camera: the card model turned by π
    poseCard(g, mid, mid, { travel: 1, arc: 0, lift: 0, bob: reduced ? 0 : Math.sin(t * 1.2) * 0.05, scale, yaw: slotYaw * b.settle + spin, roll: slotLean * b.settle, flip: 0, tremble: 0, time: t, squash: false });
    if (lights.current) lights.current.position.set(mid.x, mid.y, mid.z - 0.6);
    if (halo.current) {
      setStrength(mats.halo, haloBase, b.light);
      const s = scale * (2.4 + b.light * 1.6);
      placeAt(halo.current, 0, 0, 0, s, s * 1.2);
    }
    setStrength(mats.pillar, pillarBase, 1.3 * b.light * (1 - b.settle));
    setSparkles(mats.sparkle, sparkles && !reduced ? b.light : 0);
  });
  return (
    <>
      <group ref={lights} visible={false}>
        <Billboard>
          <mesh ref={halo} material={mats.halo} renderOrder={3}>
            <planeGeometry />
          </mesh>
        </Billboard>
        <mesh material={mats.pillar} position={[0, 6.5, -0.3]} scale={[2, 16, 1]} renderOrder={2}>
          <planeGeometry />
        </mesh>
        {sparkles && !reduced && <points geometry={geo} material={mats.sparkle} frustumCulled={false} renderOrder={9} scale={1.4} position={[0, 0, 0.8]} />}
      </group>
      <group ref={group} visible={false}>
        <BackdropCard face={BACK_FACE} cardBack={slug} backSize={1024} />
      </group>
    </>
  );
}

/** Gold comic lettering with an ink outline and a hard ink drop (NEW); parchment for copies (×n). */
function ComicLabel({ text, gold }: { text: string; gold: boolean }) {
  return (
    <group rotation={[0, 0, 0.05]}>
      <GameText position={[0.018, -0.026, -0.004]} fontSize={0.27} letterSpacing={0.03} renderOrder={19} color="#1A0C03" outlineColor="#1A0C03" outlineWidth="18%">
        {text}
      </GameText>
      <GameText fontSize={0.27} letterSpacing={0.03} renderOrder={20} color={gold ? '#FFC93C' : '#F4E7C6'} outlineColor="#2A1406" outlineWidth="12%" strokeColor={gold ? '#FFF1B0' : '#FFFFFF'} strokeWidth="1.5%">
        {text}
      </GameText>
    </group>
  );
}

interface DecorBackProps {
  /** 0 = left (slot 3), 1 = right (slot 4). */
  k: number;
  slot: StageAnchors['slots'][number];
  centreX: number;
  emit: Vector3;
  api: Clock;
  cardBackSlug: string;
  reduced: boolean;
  /** Slot 3 makes room for a dropped card back as it settles there. */
  yieldToDrop: boolean;
}

/** A face-down back in the player's design flanking the trio (pack-opening.png); decoration only. */
function DecorBack({ k, slot, centreX, emit, api, cardBackSlug, reduced, yieldToDrop }: DecorBackProps) {
  const group = useRef<Group>(null);
  const roll = slotRoll(slot.position.x, centreX, 3 + k);
  // turned toward the centre for perspective (the back faces the camera: model turned by π)
  const yaw = yawOf(slot.quaternion) - Math.sign(slot.position.x - centreX) * FAN.decorYaw;
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const pose = api.pose();
    const d = pose.decor[k];
    const room = yieldToDrop ? 1 - pose.back.settle : 1;
    g.visible = !!d && d.shown && room > 0.02;
    if (!g.visible || !d) return;
    const t = api.now();
    const bob = reduced || d.travel < 1 ? 0 : Math.sin(t * 0.8 + 1.3 + k * 2.4) * 0.08;
    poseCard(g, emit, slot.position, { travel: d.travel, arc: d.arc, lift: 0, bob, scale: SLOT_SCALE[3 + k] * d.scale * room, yaw, roll, flip: 0, tremble: 0, time: t, squash: reduced });
  });
  return (
    <group ref={group} visible={false}>
      <BackdropCard face={BACK_FACE} cardBack={cardBackSlug} backSize={1024} />
    </group>
  );
}
