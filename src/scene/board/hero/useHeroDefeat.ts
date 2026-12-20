import { useFrame } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import type { GameSnapshot } from '../../../domain/snapshot';
import type { GameOverReason, Side } from '../../../domain/types';
import { useMatch } from '../../../match/react/matchContext';
import { HERO_BREAK_AT } from '../../../vfx/effects/meta';

export interface HeroDefeat {
  impact: number;
  rate: number;
  calm: boolean;
  broken: boolean;
}

function shatters(reason: GameOverReason, health: number): boolean {
  return reason === 'heroDefeated' || (reason === 'draw' && health <= 0);
}

export function isFallen(snapshot: GameSnapshot, side: Side): boolean {
  const { result } = snapshot;
  return !!result && result.winner !== side && shatters(result.reason, snapshot.players[side].hero.health);
}

/** Cue time precedes the result commit. On a seek, restore the rim without replaying the burst. */
export function useHeroDefeat(side: Side, snapshot: GameSnapshot) {
  const controller = useMatch();
  const [effect, setEffect] = useState<HeroDefeat | null>(null);
  useEffect(() => {
    const off = controller.cues.on('hero.defeat', (cue, meta) => {
      if (cue.side !== side || !shatters(cue.reason, controller.store.getState().presented.players[side].hero.health)) return;
      const rate = meta.rate;
      setEffect({ impact: controller.clock.time + HERO_BREAK_AT / rate, rate, calm: !!(meta.reducedMotion || meta.catchUp), broken: false });
    });
    const reset = controller.cues.on('board.resync', () => setEffect(null));
    return () => { off(); reset(); };
  }, [controller, side]);
  useFrame(() => {
    if (!effect) return;
    const age = (controller.clock.time - effect.impact) * effect.rate;
    if (age >= 6) setEffect(null);
    else if (!effect.broken && age >= 0) setEffect({ ...effect, broken: true });
  });
  return { broken: effect?.broken ?? isFallen(snapshot, side), effect };
}
