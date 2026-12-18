import { useCallback } from 'react';
import { SIDES } from '../../domain/types';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { highlightedTargets } from '../../match/interaction/machine';
import { VfxLayer } from '../../vfx/runtime/VfxLayer';
import { CameraRig } from '../camera/CameraRig';
import { FrameDriver } from '../canvas/FrameDriver';
import { unitPosition } from '../layout/boardLayout';
import { DeathGhosts } from './DeathGhosts';
import { FloatingNumbers } from './FloatingNumbers';
import { PlaceholderHero } from './PlaceholderHero';
import { PlaceholderTable } from './PlaceholderTable';
import { PlaceholderToken } from './PlaceholderToken';

/**
 * The battlefield with primitive geometry, fully driven by the match controller: persistent
 * state from the PRESENTED snapshot, motion from cues. WP-BOARD swaps the primitives for the
 * real tokens/heroes/props; WP-ASSET-BATTLEFIELD swaps PlaceholderTable for the environment.
 */
export function PlaceholderMatchScene({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const controller = useMatch();
  const presented = useMatchState((s) => s.presented);
  const interaction = useMatchState((s) => s.interaction);
  const onFrame = useCallback((dt: number) => controller.tick(dt), [controller]);
  const lit = new Set(highlightedTargets(interaction).map((t) => (t.kind === 'hero' ? `hero:${t.side}` : t.id)));

  return (
    <>
      <FrameDriver onFrame={onFrame} />
      <CameraRig cues={controller.cues} reducedMotion={reducedMotion} />
      <color attach="background" args={['#120F2E']} />
      <hemisphereLight args={['#AEB6D6', '#24184F', 0.9]} />
      <directionalLight position={[4, 12, 6]} intensity={1.6} color="#FFE9A8" />
      <directionalLight position={[-6, 6, -8]} intensity={0.6} color="#2EE6D6" />
      <PlaceholderTable />
      {SIDES.map((side) => {
        const board = presented.players[side].board;
        return board.map((unit, i) => (
          <PlaceholderToken key={unit.instanceId} unit={unit} side={side} position={unitPosition(side, i, board.length)} highlighted={lit.has(unit.instanceId)} />
        ));
      })}
      {SIDES.map((side) => (
        <PlaceholderHero key={side} side={side} hero={presented.players[side].hero} highlighted={lit.has(`hero:${side}`)} />
      ))}
      <DeathGhosts />
      <FloatingNumbers />
      <VfxLayer />
    </>
  );
}
