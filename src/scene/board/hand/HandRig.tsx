import { useFrame, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react';
import type { Group, PerspectiveCamera } from 'three';
import { isHiddenCard, type CardFace } from '../../../domain/cards';
import { fullInteraction } from '../../../match/interaction/machine';
import { useMatchState } from '../../../match/react/matchContext';
import { selectIsMyTurn, selectPlayableCardIds } from '../../../match/selectors';
import { useBoardUiState } from '../hooks';
import { HandCard, type HandFrame } from './HandCard';
import { followCamera, heldAs, heldSlot } from './handState';
import { backSpecFor, castPose, fanPoses, fanSpecFor, handHitRects, liftPose } from './handFan';
import { HandGlow } from './handGlow';
import { DropGlow } from './DropGlow';
import { OpponentHand } from './OpponentHand';

/**
 * Both hands, in camera space (they stay glued to the screen edges whatever the camera does):
 * the own fan at the bottom (cards from pieces.card.hand.*), the opponent's backs at the top.
 * The rig copies the live camera each frame BEFORE the cards run (it subscribes first).
 */
export function HandRig() {
  const self = useMatchState((s) => s.presented.players.self.hand);
  const opponent = useMatchState((s) => s.presented.players.opponent);
  const ownCount = useMatchState((s) => s.presented.players.self.board.length);
  const interaction = useMatchState((s) => s.interaction);
  const playable = useMatchState(selectPlayableCardIds);
  const myTurn = useMatchState(selectIsMyTurn);
  const hovered = useBoardUiState((s) => s.hoveredHand);
  const dragging = useBoardUiState((s) => s.dragging);
  const touch = useBoardUiState((s) => s.pointerType !== 'mouse');
  const size = useThree((s) => s.size);
  const rig = useRef<Group>(null);
  const frame = useRef<HandFrame>({
    aspect: 16 / 9,
    tan: Math.tan((15 * Math.PI) / 180),
    touch: false,
  });
  const glow = useMemo(() => new HandGlow(), []);
  useEffect(() => () => glow.dispose(), [glow]);

  const cards = useMemo(() => self.filter((c): c is CardFace => !isHiddenCard(c) && c.instanceId !== null), [self]);
  const aspect = size.width / Math.max(1, size.height);
  const spec = fanSpecFor(size.width, size.height);
  const i = fullInteraction(interaction);
  const idle = i.mode === 'idle';
  const focusIndex = idle && hovered ? cards.findIndex((c) => c.instanceId === hovered) : -1;
  const focus = focusIndex >= 0 ? focusIndex : null;
  const poses = fanPoses(cards.length, aspect, spec, focus);
  const hits = handHitRects(cards.length, aspect, spec, focus);
  const cast = castPose(aspect, spec);
  const overBoard = i.mode === 'card' && i.overBoard;
  const playableSet = useMemo(() => new Set(playable), [playable]);

  return (
    <>
      <RigFollow rig={rig} frame={frame} touch={touch} />
      <group ref={rig}>
        {cards.map((card, index) => {
          const id = card.instanceId as string;
          const held = heldAs(interaction, id, dragging);
          const canPlay = myTurn && playableSet.has(id);
          return (
            <Suspense key={id} fallback={null}>
              <HandCard
                card={card}
                pose={poses[index]}
                lift={liftPose(poses[index].x, aspect, spec, cards.length)}
                cast={cast}
                hit={hits[index]}
                held={held}
                slot={heldSlot(interaction, id)}
                ownCount={ownCount}
                overBoard={overBoard}
                playable={canPlay && (idle || held !== 'rest')}
                dimmed={myTurn && !canPlay && held === 'rest'}
                open={index === focus || held === 'armed' || held === 'drag' || held === 'aim'}
                frame={frame}
                glow={glow}
              />
            </Suspense>
          );
        })}
        <Suspense fallback={null}>
          <OpponentHand count={opponent.hand.length} cardBack={opponent.cardBack} spec={backSpecFor(size.width, size.height)} frame={frame} />
        </Suspense>
      </group>
      <DropGlow />
      <primitive object={glow.mesh} />
      <GlowClock glow={glow} />
    </>
  );
}

function RigFollow({ rig, frame, touch }: { rig: RefObject<Group | null>; frame: RefObject<HandFrame>; touch: boolean }) {
  useFrame(({ camera, size }) => {
    const g = rig.current;
    const f = frame.current;
    if (!g || !f) return;
    followCamera(g, f, camera as PerspectiveCamera, size.width / Math.max(1, size.height), touch);
  });
  return null;
}

function GlowClock({ glow }: { glow: HandGlow }) {
  useFrame((state) => glow.setTime(state.clock.elapsedTime));
  return null;
}
