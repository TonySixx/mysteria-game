import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { Group, Mesh, Vector3, type PerspectiveCamera } from 'three';
import type { CardFace } from '../../../domain/cards';
import { useMatch } from '../../../match/react/matchContext';
import { registerAnchor, anchorPosition } from '../../anchors/anchors';
import { useModel } from '../../assets/useModel';
import { slotX, rowZ } from '../../layout/boardLayout';
import { GameText } from '../../text/GameText';
import { useCardArt } from '../../textures/useCardArt';
import { handRefused } from '../boardView';
import { useBoardUi, useProxies } from '../hooks';
import { useProxyRef } from '../input/proxies';
import { useModelArt } from '../pieces/modelArt';
import { StatGem, type StatTone } from '../shared/StatGem';
import { damp } from '../shared/springs';
import { HAND_DISTANCE, ndcToView, type CardPose, type HitRect } from './handFan';
import type { HandGlow } from './handGlow';
import type { HandPoses } from './handPoses';
import { CARD_MODEL_H, HAND_ART_ASPECT, prepareHandModel, unitPlane } from './handModel';

/** How a hand card is held right now (from the interaction machine). */
export type HeldAs =
  /** In the fan (resting or lifted). */
  | 'rest'
  /** Pressed and dragged: follows the pointer. */
  | 'drag'
  /** Clicked without a drag (tap-tap): stays lifted until the second tap. */
  | 'armed'
  /** Targeted spell choosing a target: waits above the hand, the ribbon leaves from it. */
  | 'aim'
  /** Unit dropped on a slot, choosing its battlecry target / sent: hovers small at the slot. */
  | 'slot'
  /** Spell / secret sent, waiting for the server. */
  | 'sent';

/** Per-frame view of the camera-space plane, written by the rig before the cards run. */
export interface HandFrame {
  aspect: number;
  /** tan(fov / 2) of the live camera. */
  tan: number;
  touch: boolean;
}

export interface HandCardProps {
  card: CardFace;
  /** Pose in the fan (already lifted when this card has the focus). */
  pose: CardPose;
  /** The lifted pose (armed cards stay lifted). */
  lift: CardPose;
  cast: CardPose;
  hit: HitRect;
  held: HeldAs;
  /** Own-row slot (units at a slot) and the own row's count without it. */
  slot: number | null;
  ownCount: number;
  /** Held unit card over the table: shrinks toward its token. */
  overBoard: boolean;
  playable: boolean;
  dimmed: boolean;
  /** Full face (name, rules, stats) readable: lifted or held. */
  open: boolean;
  frame: RefObject<HandFrame>;
  glow: HandGlow;
  /** Where every hand card was last drawn (played-card flights leave from there). */
  poses: HandPoses;
  /** The lifted card (hovered / pressed / tap-armed): the HUD's `hand:focus` anchor follows it. */
  lifted: boolean;
}

const TEXT_ORDER = 86;
const GEM_RADIUS = 0.135;
const tmp = { v: new Vector3() };

function costTone(card: CardFace): StatTone {
  if (card.baseManaCost === undefined || card.baseManaCost === card.manaCost) return 'normal';
  return card.manaCost < card.baseManaCost ? 'cheaper' : 'taxed';
}

/** World point → view units (see handFan). */
function projectToView(world: Vector3, camera: PerspectiveCamera, aspect: number): { x: number; y: number } {
  tmp.v.copy(world).project(camera);
  return ndcToView(tmp.v.x, tmp.v.y, aspect);
}

/**
 * One card of the own hand (pieces.card.hand.<type>, painted gold frame) on the rig's
 * camera-space plane: rests in the fan, lifts on hover / press, follows a drag, waits above the
 * hand while a targeted spell aims, hovers at the slot of a placed unit. Its shared model parts
 * are drawn instanced (MeshBatcher), its glow / dim with every other card's in one draw.
 */
export const HandCard = memo(function HandCard(props: HandCardProps) {
  const { card, hit, frame, glow } = props;
  const controller = useMatch();
  const ui = useBoardUi();
  const registry = useProxies();
  const id = card.instanceId ?? '';
  const model = useModel(`pieces.card.hand.${card.type}`, {
    side: 'self',
    rarity: card.rarity,
    artShape: 'roundRect',
    artAspect: HAND_ART_ASPECT,
  });
  const texture = useCardArt(card.image, 512);
  useModelArt(model, texture);
  const batchOwner = useMemo(() => ui.batcher.owner(), [ui]);
  useEffect(() => {
    prepareHandModel(model, 81);
    return ui.batcher.register(batchOwner, model.scene);
  }, [model, ui, batchOwner]);

  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const rightEdge = useRef<Group>(null);
  const proxy = useRef<Mesh>(null);
  const registerProxy = useProxyRef(registry, { kind: 'hand', id });
  const proxyRef = useCallback(
    (o: Mesh | null) => {
      proxy.current = o;
      return registerProxy(o);
    },
    [registerProxy],
  );
  const live = useRef(props);
  useEffect(() => {
    live.current = props;
  });
  const anim = useRef({
    init: false,
    x: 0,
    y: 0,
    h: 0,
    roll: 0,
    z: 0,
    glow: 0,
    dim: 0,
    shake: 0,
    lastX: 0,
    slot: -1,
  });

  useEffect(() => {
    const g = root.current;
    const r = rightEdge.current;
    if (!g || !r || !id) return;
    const offCentre = registerAnchor(`card:${id}`, g);
    // The card's right edge, middle (the HUD's rules box sits flush beside the lifted card).
    const offRight = registerAnchor(`card:${id}:right`, r);
    return () => {
      offCentre();
      offRight();
    };
  }, [id]);

  // The lifted card is the HUD's `hand:focus` (centre) / `hand:focus:right` (right edge, middle).
  const lifted = props.lifted;
  useEffect(() => {
    const g = root.current;
    const r = rightEdge.current;
    if (!lifted || !g || !r) return;
    const offCentre = registerAnchor('hand:focus', g);
    const offRight = registerAnchor('hand:focus:right', r);
    return () => {
      offCentre();
      offRight();
    };
  }, [lifted]);

  useEffect(() => {
    const a = anim.current;
    a.slot = glow.alloc();
    return () => {
      glow.release(a.slot);
      a.slot = -1;
    };
  }, [glow]);

  useEffect(
    () =>
      controller.store.subscribe((next, prev) => {
        if (handRefused(next.feedback, prev.feedback, id)) anim.current.shake = 1;
      }),
    [controller, id],
  );

  useFrame((state) => {
    const g = root.current;
    const b = body.current;
    const f = frame.current;
    if (!g || !b || !f) return;
    const p = live.current;
    const a = anim.current;
    const real = Math.min(controller.clock.realDelta, 0.1);
    const camera = state.camera as PerspectiveCamera;

    // Target pose (view units).
    let tx = p.pose.x;
    let ty = p.pose.y;
    let th = p.pose.h;
    let tr = p.pose.roll;
    let tz = p.pose.z;
    let rate = 14;
    if (p.held === 'drag') {
      const v = ndcToView(ui.pointer.ndc.x, ui.pointer.ndc.y, f.aspect);
      const shrink = p.overBoard ? (card.type === 'unit' ? 0.62 : 0.8) : 0.92;
      th = p.pose.h * shrink;
      tx = v.x;
      // Under a finger the card rides above it, readable.
      ty = v.y + (f.touch ? th * 0.55 : th * 0.15);
      tr = Math.max(-0.3, Math.min(0.3, -(tx - a.lastX) * 9));
      tz = 0.7;
      rate = 30;
    } else if (p.held === 'armed') {
      ({ x: tx, y: ty, h: th, roll: tr, z: tz } = p.lift);
    } else if (p.held === 'aim') {
      ({ x: tx, y: ty, h: th, roll: tr, z: tz } = p.cast);
    } else if (p.held === 'slot' && p.slot !== null) {
      tmp.v.set(slotX(p.slot, p.ownCount + 1, 'self'), 0.6, rowZ('self'));
      const v = projectToView(tmp.v, camera, f.aspect);
      tx = v.x;
      ty = v.y;
      th = p.pose.h * 0.5;
      tr = 0;
      tz = 0.6;
    } else if (p.held === 'sent') {
      th = p.pose.h * 0.8;
      tx = a.x;
      ty = a.y;
      tr = 0;
      tz = 0.6;
    }

    if (!a.init) {
      a.init = true;
      const entry = ui.entries.get(id);
      ui.entries.delete(id);
      a.x = tx;
      a.y = ty;
      a.h = th;
      a.roll = tr;
      a.z = tz;
      if (entry === 'deck' && anchorPosition('prop:deck:self', tmp.v)) {
        const v = projectToView(tmp.v, camera, f.aspect);
        Object.assign(a, { x: v.x, y: v.y, h: th * 0.45, roll: 0.6, z: 0.4 });
      } else if (entry === 'other') {
        Object.assign(a, { x: tx, y: 0.05, h: th * 0.2, roll: 0, z: 0.4 });
      }
    }
    a.lastX = a.x;
    a.x = damp(a.x, tx, rate, real);
    a.y = damp(a.y, ty, rate, real);
    a.h = damp(a.h, th, rate, real);
    a.roll = damp(a.roll, tr, rate * 0.8, real);
    a.z = damp(a.z, tz, rate, real);
    a.shake = Math.max(0, a.shake - real * 2.6);
    const shakeX = a.shake > 0 ? Math.sin(a.shake * 38) * 0.012 * a.shake : 0;

    // View units → world units on this card's depth (screen size stays exact).
    const depth = HAND_DISTANCE - a.z;
    const vh = 2 * depth * f.tan;
    g.position.set((a.x + shakeX) * vh, a.y * vh, -depth);
    g.rotation.set(0, 0, a.roll);
    b.scale.setScalar((a.h * vh) / CARD_MODEL_H);
    p.poses.setOwn(id, a.x + shakeX, a.y, a.roll, a.h, a.z);

    // Pointer column (resting rect), on the hand plane.
    const px = proxy.current;
    if (px) {
      const pv = 2 * HAND_DISTANCE * f.tan;
      px.position.set(((hit.left + hit.right) / 2) * pv, ((hit.bottom + hit.top) / 2) * pv, -HAND_DISTANCE);
      px.scale.set((hit.right - hit.left) * pv, (hit.top - hit.bottom) * pv, 1);
    }

    // Glow (playable; brighter while held) and dim (unplayable on my turn).
    a.glow = damp(a.glow, p.playable ? (p.held !== 'rest' || p.open ? 1.2 : 0.5) : 0, 10, real);
    a.dim = damp(a.dim, p.dimmed ? 0.42 : 0, 10, real);
    g.updateMatrixWorld(true);
    glow.write(a.slot, b, a.glow, a.dim);
    ui.batcher.write(batchOwner, g);
  });

  const unit = card.type === 'unit';
  const anchors = model.anchors;
  const at = (o: { position: Vector3 } | undefined, fallback: [number, number, number], lift = 0.012): [number, number, number] => (o ? [o.position.x, o.position.y, o.position.z + lift] : fallback);
  return (
    <>
      <group ref={root}>
        <group ref={body}>
          <primitive object={model.scene} />
          <group ref={rightEdge} position={[0.75, 0, 0]} />
          <StatGem
            kind="mana"
            value={card.manaCost}
            tone={costTone(card)}
            radius={GEM_RADIUS}
            facing="front"
            gem={false}
            gemNode={model.nodes.card__gemMana}
            position={at(anchors.manaGem, [-0.597, 0.88, 0.078])}
            renderOrder={TEXT_ORDER}
            // The dark blue gem gives the contrast: no outline pass (one draw per card).
            outline={null}
          />
          {/* The full face mounts on focus: its text may suspend on a first font load, never the card or its pointer column. */}
          <Suspense fallback={null}>
            {props.open && unit && card.attack !== undefined && (
              <StatGem
                kind="attack"
                value={card.attack}

                radius={GEM_RADIUS}
                facing="front"
                gem={false}
                gemNode={model.nodes.card__gemAttack}
                position={at(anchors.attackGem, [-0.552, -0.825, 0.078])}
                renderOrder={TEXT_ORDER}
              />
            )}
            {props.open && unit && card.health !== undefined && (
              <StatGem
                kind="health"
                value={card.health}

                radius={GEM_RADIUS}
                facing="front"
                gem={false}
                gemNode={model.nodes.card__gemHealth}
                position={at(anchors.healthGem, [0.557, -0.826, 0.078])}
                renderOrder={TEXT_ORDER}
              />
            )}
            {/* Name on the showcase ribbon; the rules are the HUD's box beside the lifted card. */}
            {props.open && (
              <GameText font="body" position={at(anchors.name, [0, -0.525, 0.03], 0.02)} fontSize={0.12} maxWidth={1.15} renderOrder={TEXT_ORDER}>
                {card.name}
              </GameText>
            )}
          </Suspense>
        </group>
      </group>
      <mesh ref={proxyRef} geometry={unitPlane()} visible={false} />
    </>
  );
});
