import type { AimArrow } from '../../../match/selectors';

/** Aim colours (style: teal = own action / friendly target, magenta-red = hostile, grey = nothing valid). */
export const AIM_COLORS = { friendly: '#2EE6D6', enemy: '#FF3B6B', none: '#8C8AA6' } as const;
/** Seconds the ribbon takes to draw out from its source when aiming starts. */
export const AIM_DRAW_S = 0.14;

export type AimTone = keyof typeof AIM_COLORS;

/** Ribbon colour: the hot target's tone, own action teal while it is not over anything valid… grey. */
export function aimTone(arrow: AimArrow, tone: 'enemy' | 'friendly' | null): AimTone {
  if (!arrow.to) return 'none';
  return tone === 'enemy' ? 'enemy' : 'friendly';
}
