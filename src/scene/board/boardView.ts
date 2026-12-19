import { entityKey, type TargetRef } from '../../domain/entities';
import { highlightedTargets, type InteractionState } from '../../match/interaction/machine';
import type { TargetMark } from './aim/TargetRing';

/** Own-row gap while a unit card is dragged over the board, held while its play is pending. */
export function ownRowGap(interaction: InteractionState, reserved: number | null): number | null {
  if (interaction.mode === 'card' && interaction.isUnit && interaction.slot !== null && interaction.overBoard) return interaction.slot;
  if (interaction.mode === 'pending' && interaction.intent.type === 'playCard' && interaction.intent.position !== undefined) return interaction.intent.position;
  return reserved;
}

export interface TargetView {
  valid: Set<string>;
  hot: string | null;
  aiming: boolean;
}

export function targetView(interaction: InteractionState): TargetView {
  const targets: TargetRef[] = highlightedTargets(interaction);
  const aiming = interaction.mode === 'attack' || interaction.mode === 'heroPower' || (interaction.mode === 'card' && interaction.requiresTarget);
  const hot = 'hoverTarget' in interaction && interaction.hoverTarget ? entityKey(interaction.hoverTarget) : null;
  return { valid: new Set(targets.map(entityKey)), hot, aiming };
}

export function markOf(view: TargetView, key: string): TargetMark {
  if (!view.valid.has(key)) return 'none';
  return view.hot === key ? 'hot' : 'valid';
}
