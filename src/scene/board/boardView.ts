import { entityKey } from '../../domain/entities';
import { fullInteraction, type InteractionState } from '../../match/interaction/machine';
import type { Highlights } from '../../match/selectors';
import type { TargetMark } from './aim/TargetRing';

/**
 * Own-row gap: the insertion slot while a unit card is placed over the board, the slot it was
 * dropped on while its battlecry aims (phase `aim`), the slot of a pending play, else the
 * reserved gap between an accepted play and its summon.
 */
export function ownRowGap(stored: InteractionState, reserved: number | null): number | null {
  const i = fullInteraction(stored);
  if (i.mode === 'card' && i.cardType === 'unit') {
    if (i.phase === 'aim' && i.position !== null) return i.position;
    if (i.phase === 'place' && i.slot !== null && i.overBoard) return i.slot;
  }
  if (i.mode === 'pending' && i.intent.type === 'playCard' && i.intent.position !== undefined) return i.intent.position;
  return reserved;
}

/** Something is choosing a target (attack, hero power, a card in its `aim` phase). */
export function isAiming(stored: InteractionState): boolean {
  const i = fullInteraction(stored);
  return i.mode === 'attack' || i.mode === 'heroPower' || (i.mode === 'card' && i.phase === 'aim');
}

export interface TargetView {
  valid: Set<string>;
  hot: string | null;
  aiming: boolean;
}

/** Board marks from WP-MATCH's `selectHighlights` (authoritative valid targets + the hot one). */
export function targetView(highlights: Highlights, stored: InteractionState): TargetView {
  return { valid: new Set(highlights.valid.map(entityKey)), hot: highlights.hot ? entityKey(highlights.hot) : null, aiming: isAiming(stored) };
}

export function markOf(view: TargetView, key: string): TargetMark {
  if (!view.valid.has(key)) return 'none';
  return view.hot === key ? 'hot' : 'valid';
}
