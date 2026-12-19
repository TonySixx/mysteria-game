import { useFrame } from '@react-three/fiber';
import { Suspense, memo, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Group, Mesh, Object3D, Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera } from 'three';
import { isHiddenCard, type CardFace } from '../../../domain/cards';
import type { CueMap } from '../../../match/cues';
import { useMatch } from '../../../match/react/matchContext';
import { anchorPosition, registerAnchor } from '../../anchors/anchors';
import { useModel } from '../../assets/useModel';
import { useCardBackMaterial } from '../../cardBacks/useCardBackMaterial';
import { rowZ, slotX } from '../../layout/boardLayout';
import { GameText } from '../../text/GameText';
import { useCardArt } from '../../textures/useCardArt';
import { useModelArt } from '../pieces/modelArt';
import { StatGem } from '../shared/StatGem';
import { HAND_DISTANCE, revealPose, type CardPose, type FanSpec } from './handFan';
import type { HandFrame } from './HandCard';
import { CARD_MODEL_H, HAND_ART_ASPECT } from './handModel';
import type { HandPoses } from './handPoses';
import { flightFrame, flightPlan, newFlightFrame, type FlightPlan } from './playFlight';

type PlayCue = CueMap['card.play'];

/** One played card in the air (cue `card.play`), timed by the cue's clock. */
interface Flight {
  key: number;
  cue: PlayCue;
  plan: FlightPlan;
  /** Where it left the hand (view units). */
  from: CardPose;
  /** Game clock at the cue, and the cue's rate. */
  start: number;
  rate: number;
  cut: boolean;
  /** Units in the target row before the summon commits (the landing slot's row). */
  rowCount: number;
  cardBack: string;
}

const MAX_FLIGHTS = 3;
const FLIGHT_ORDER = 90;
const GEM_RADIUS = 0.135;

export interface PlayFlightsProps {
  poses: HandPoses;
  frame: RefObject<HandFrame>;
  spec: FanSpec;
}

/**
 * Every action is rendered on the table: the played card itself leaves the hand and plays out
 * on the presenter's schedule (playFlight.ts). The opponent's card comes out of their hand face
 * down, turns over at the reveal spot and stays readable, then lands on its slot (unit), dissolves
 * as its cast leaves from it (spell) or goes face down to the secret zone (secret). An own card
 * continues from where it was released. The flying card is the `card:<id>` anchor `aim.show`
 * and the cast effect start from.
 */
export function PlayFlights({ poses, frame, spec }: PlayFlightsProps) {
  const controller = useMatch();
  const [flights, setFlights] = useState<Flight[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    const offPlay = controller.cues.on('card.play', (p, meta) => {
      const plan = flightPlan(p);
      if (!plan) return;
      const from: CardPose = { x: 0, y: -0.6, roll: 0, h: spec.cardH, z: 0.2 };
      const found = p.side === 'self' && p.card.instanceId ? poses.ownPose(p.card.instanceId, from) : poses.backPose(p.handIndex, from);
      if (!found && p.side === 'opponent') Object.assign(from, { x: 0, y: 0.6, roll: 0, h: spec.cardH * 0.5, z: 0.2 });
      const state = controller.store.getState().presented.players[p.side];
      seq.current += 1;
      const flight: Flight = {
        key: seq.current,
        cue: p,
        plan,
        from,
        start: controller.clock.time,
        rate: Math.max(0.01, meta.rate),
        cut: meta.reducedMotion === true,
        rowCount: state.board.length,
        cardBack: state.cardBack,
      };
      setFlights((list) => [...list.slice(-(MAX_FLIGHTS - 1)), flight]);
    });
    const offResync = controller.cues.on('board.resync', () => setFlights([]));
    return () => {
      offPlay();
      offResync();
    };
  }, [controller, poses, spec]);

  const done = useCallback((key: number) => setFlights((list) => list.filter((f) => f.key !== key)), []);

  return (
    <>
      {flights.map((f) => (
        <Suspense key={f.key} fallback={null}>
          {isHiddenCard(f.cue.card) ? <FlightBack flight={f} frame={frame} spec={spec} done={done} /> : <FlightFace flight={f} face={f.cue.card} frame={frame} spec={spec} done={done} />}
        </Suspense>
      ))}
    </>
  );
}

interface FlightProps {
  flight: Flight;
  frame: RefObject<HandFrame>;
  spec: FanSpec;
  done: (key: number) => void;
}

const scratch = { v: new Vector3(), ndc: new Vector2(), ray: new Raycaster() };
/**
 * Effects and aim ribbons run over the table: the card's `card:<id>` anchor is the table point under
 * the flying card (AimLayer does the same for a held card), so they start where the card is seen.
 */
const SOURCE_PLANE = new Plane(new Vector3(0, 1, 0), -0.6);

/** Per-flight frame driver: poses the root (camera space) and the body scale; moves the `card:<id>` anchor. */
function useFlight(flight: Flight, frame: RefObject<HandFrame>, spec: FanSpec, done: (key: number) => void, faceDown: boolean): { root: RefObject<Group | null>; body: RefObject<Group | null> } {
  const controller = useMatch();
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const scratchFrame = useRef({ out: newFlightFrame(), reveal: { x: 0, y: 0, roll: 0, h: 0, z: 0 } as CardPose, to: { x: 0, y: 0, roll: 0, h: 0, z: 0 } as CardPose, finished: false });
  const [anchor] = useState(() => new Object3D());
  const id = flight.cue.card.instanceId;

  useEffect(() => {
    if (!id) return;
    return registerAnchor(`card:${id}`, anchor);
  }, [id, anchor]);

  useFrame((state) => {
    const g = root.current;
    const b = body.current;
    const f = frame.current;
    const work = scratchFrame.current;
    if (!g || !b || !f || work.finished) return;
    const t = (controller.clock.time - flight.start) * flight.rate;
    const { cue, plan } = flight;
    revealPose(f.aspect, cue.side, spec, work.reveal);
    exitPose(flight, state.camera as PerspectiveCamera, f.aspect, work.reveal, work.to);
    const fr = flightFrame(plan, t, flight.from, work.reveal, work.to, faceDown, cue.side === 'opponent', flight.cut, work.out);
    const p = fr.pose;
    const depth = HAND_DISTANCE - p.z;
    const vh = 2 * depth * f.tan;
    g.position.set(p.x * vh, p.y * vh, -depth);
    // Turned away about the vertical axis; a back's roll is stored mirrored (HandPoses.setBack).
    g.rotation.set(0, fr.flip * Math.PI, p.roll);
    b.scale.setScalar(Math.max(1e-4, (p.h * vh * fr.scale) / CARD_MODEL_H));
    g.visible = fr.scale > 0.001;
    // The table point under the card's centre (view units → NDC → ray onto the source plane).
    scratch.ndc.set((p.x * 2) / f.aspect, p.y * 2);
    scratch.ray.setFromCamera(scratch.ndc, state.camera);
    if (scratch.ray.ray.intersectPlane(SOURCE_PLANE, scratch.v)) {
      anchor.position.copy(scratch.v);
      anchor.updateMatrixWorld();
    }
    if (t >= plan.end) {
      work.finished = true;
      g.visible = false;
      done(flight.key);
    }
  });
  return { root, body };
}

/** Where the exit goes: the landing slot (a little above the table, token size) or the secret zone. */
function exitPose(flight: Flight, camera: PerspectiveCamera, aspect: number, reveal: CardPose, out: CardPose): void {
  const { cue } = flight;
  const v = scratch.v;
  if (cue.as === 'unit') {
    const index = Math.max(0, Math.min(flight.rowCount, cue.position ?? flight.rowCount));
    v.set(slotX(index, flight.rowCount + 1, cue.side), 1.2, rowZ(cue.side));
  } else if (!anchorPosition(`secret:${cue.side}:0`, v)) {
    anchorPosition(`hero:${cue.side}`, v);
  }
  v.project(camera);
  // NDC → view units (handFan.ndcToView, without its allocation).
  out.x = (v.x * aspect) / 2;
  out.y = v.y / 2;
  out.roll = 0;
  out.h = reveal.h * (cue.as === 'unit' ? 0.3 : 0.22);
  out.z = 0.5;
}

/** The back of a played card (camera space, turned away = the back faces the camera). */
function prepare(scene: Object3D, back: Mesh['material'] | null): void {
  scene.traverse((o) => {
    o.renderOrder = FLIGHT_ORDER;
    if (back && o.name === 'card__back' && (o as Mesh).isMesh) (o as Mesh).material = back;
  });
}

const FlightFace = memo(function FlightFace({ flight, face, frame, spec, done }: FlightProps & { face: CardFace }) {
  const side = flight.cue.side;
  const model = useModel(`pieces.card.hand.${face.type}`, { side, rarity: face.rarity, artShape: 'roundRect', artAspect: HAND_ART_ASPECT });
  const back = useCardBackMaterial(flight.cardBack);
  const texture = useCardArt(face.image, 512);
  useModelArt(model, texture);
  useEffect(() => prepare(model.scene, back), [model, back]);
  const { root, body } = useFlight(flight, frame, spec, done, false);
  const anchors = model.anchors;
  const at = (o: { position: Vector3 } | undefined, fallback: [number, number, number], lift = 0.012): [number, number, number] => (o ? [o.position.x, o.position.y, o.position.z + lift] : fallback);
  const unit = face.type === 'unit';
  return (
    <group ref={root}>
      <group ref={body}>
        <primitive object={model.scene} />
        <StatGem kind="mana" value={face.manaCost} radius={GEM_RADIUS} facing="front" gem={false} gemNode={model.nodes.card__gemMana} position={at(anchors.manaGem, [-0.597, 0.88, 0.078])} renderOrder={FLIGHT_ORDER + 2} outline={null} />
        <Suspense fallback={null}>
          {unit && face.attack !== undefined && (
            <StatGem kind="attack" value={face.attack} radius={GEM_RADIUS} facing="front" gem={false} gemNode={model.nodes.card__gemAttack} position={at(anchors.attackGem, [-0.552, -0.825, 0.078])} renderOrder={FLIGHT_ORDER + 2} />
          )}
          {unit && face.health !== undefined && (
            <StatGem kind="health" value={face.health} radius={GEM_RADIUS} facing="front" gem={false} gemNode={model.nodes.card__gemHealth} position={at(anchors.healthGem, [0.557, -0.826, 0.078])} renderOrder={FLIGHT_ORDER + 2} />
          )}
          <GameText font="body" position={at(anchors.name, [0, -0.525, 0.03], 0.02)} fontSize={0.12} maxWidth={1.15} renderOrder={FLIGHT_ORDER + 2}>
            {face.name}
          </GameText>
        </Suspense>
      </group>
    </group>
  );
});

/** A hidden card (the opponent's secret): only its back, never turned up. */
const FlightBack = memo(function FlightBack({ flight, frame, spec, done }: FlightProps) {
  const model = useModel('pieces.card.hand.unit', { side: flight.cue.side });
  const back = useCardBackMaterial(flight.cardBack);
  const geometry = model.nodes.card__back instanceof Mesh ? model.nodes.card__back.geometry : null;
  const { root, body } = useFlight(flight, frame, spec, done, true);
  return (
    <group ref={root}>
      <group ref={body}>{geometry && <mesh geometry={geometry} material={back} renderOrder={FLIGHT_ORDER} />}</group>
    </group>
  );
});
